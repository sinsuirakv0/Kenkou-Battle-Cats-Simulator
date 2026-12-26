use crate::{battle::runtime::BattleFrame, battle_wire::FrameCompression, cache::Cache};
use anyhow::{Context, Result, ensure};
use include_dir::{Dir, include_dir};
use kbcs_data::{import, store::Database};
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    io::Write,
    path::PathBuf,
    sync::{
        Arc, Mutex, Weak,
        atomic::{AtomicBool, Ordering},
    },
};

static UI: Dir<'_> = include_dir!("$CARGO_MANIFEST_DIR/../../ui");
static PHONE_RUNTIME: Dir<'_> = include_dir!("$OUT_DIR/phone-runtime");

const REPLAY_ENGINE: &str = env!("KBCS_REPLAY_ENGINE");

fn replay_mode(url: &url::Url) -> Result<Option<String>> {
    let mut query = url.query_pairs().filter(|(key, _)| key == "replay");
    let Some((_, mode)) = query.next() else {
        ensure!(!url.query_pairs().any(|(key, _)| key == "engine" || key == "revision"), "リプレイ指定がありません");
        return Ok(None);
    };
    ensure!(
        matches!(mode.as_ref(), "record" | "play") && query.next().is_none(),
        "リプレイの開始方法が不正です"
    );
    let mut ids = url.query_pairs().filter(|(key, _)| key == "engine");
    ensure!(
        ids.next().is_some_and(|(_, id)| id == REPLAY_ENGINE) && ids.next().is_none(),
        "リプレイと現在の戦闘エンジンが一致しません"
    );
    Ok(Some(mode.into_owned()))
}

pub struct Reply {
    pub status: u16,
    pub mime: &'static str,
    pub bytes: Vec<u8>,
}
impl Reply {
    fn battle(
        mut frame: BattleFrame<'_>,
        packed: Option<(std::time::Instant, FrameCompression)>,
        compact: bool,
    ) -> Result<Self> {
        if let Some((started, compression)) = packed {
            let commands = frame
                .scene
                .as_mut()
                .map(|scene| std::mem::take(&mut scene.commands))
                .unwrap_or_default();
            let bytes = if compact {
                crate::battle_wire::encode_compact(&frame, &commands, started, compression)?
            } else {
                crate::battle_wire::encode(&frame, &commands, started, compression)?
            };
            return Ok(Self {
                status: 200,
                mime: "application/x-kbcs-battle-frame",
                bytes,
            });
        }
        Self::serialized(&frame)
    }
    fn serialized(value: &impl serde::Serialize) -> Result<Self> {
        Ok(Self {
            status: 200,
            mime: "application/json; charset=utf-8",
            bytes: serde_json::to_vec(value)?,
        })
    }
    pub fn overloaded() -> Self {
        Self {
            status: 503,
            mime: "application/json",
            bytes: br#"{"error":"Requests are busy; retry shortly"}"#.to_vec(),
        }
    }
    fn json(value: Value) -> Self {
        Self {
            status: 200,
            mime: "application/json; charset=utf-8",
            bytes: serde_json::to_vec(&value).unwrap_or_default(),
        }
    }
    fn error(error: anyhow::Error) -> Self {
        let mut reply = Self::json(json!({"error":format!("{error:#}")}));
        reply.status = 400;
        reply
    }
}

#[derive(Default)]
struct Progress {
    verification: Option<Value>,
    message: String,
    error: Option<String>,
}

fn verification_message(value: &Value) -> &'static str {
    if value["ok"] == true {
        return "検査が完了しました";
    }
    if value["managedRelease"] == true {
        "不足・破損を検出しました。「原本を再取得・修復」で配布版を再取得し、修復後にもう一度検査してください。"
    } else {
        "不足・破損を検出しました。手動取り込み元の原本を確認・復元し、「原本からDBを作り直す」で再生成後、もう一度検査してください。"
    }
}

#[test]
fn verification_guidance_distinguishes_managed_and_manual_sources() {
    assert_eq!(
        verification_message(&json!({"ok":true})),
        "検査が完了しました"
    );
    let managed = json!({"ok":false, "managedRelease":true});
    assert!(verification_message(&managed).contains("原本を再取得・修復"));
    let manual = json!({"ok":false, "managedRelease":false});
    assert!(verification_message(&manual).contains("手動取り込み元"));
    assert!(verification_message(&manual).contains("原本からDBを作り直す"));
}

#[derive(Clone)]
pub struct Service {
    started: std::time::Instant,
    launch_id: u128,
    pub root: PathBuf,
    pub region: String,
    source: String,
    busy: Arc<AtomicBool>,
    progress: Arc<Mutex<Progress>>,
    catalog: Arc<Mutex<CatalogCache>>,
    scenes: Arc<Mutex<Cache<SceneSlot>>>,
    audio: Arc<Mutex<BTreeMap<i64, Weak<Mutex<()>>>>>,
    poses: Arc<Mutex<Cache<ModelSlot>>>,
    battles: Arc<Mutex<BTreeMap<String, BattleSlot>>>,
    recordings: Arc<crate::recording::Recordings>,
    pub phone: Arc<crate::phone::Phone>,
    phone_surface: bool,
    abyss: Arc<crate::abyss::Searches>,
    pub persist_rewards: bool,
    pub workers: Arc<crate::workers::Workers>,
    runtime: Arc<Mutex<crate::runtime::Monitor>>,
    updates: Arc<crate::updates::Manager>,
    events: Arc<kbcs_data::event_schedule::Events>,
    pub desktop: bool,
}

type CatalogCache = Cache<(PathBuf, Vec<u8>)>;
type SceneSlot = Slot<(Database, crate::scene::Scene)>;
type ModelSlot = Slot<Arc<kbcs_bridge::render::Model>>;
type BattleSlot = Arc<Mutex<HostBattle>>;

struct HostBattle {
    _snapshot: kbcs_data::releases::FileLock,
    session: Option<crate::battle::Session>,
    receipt: crate::battle_rewards::Receipt,
    replay: bool,
    payment: Option<(u32, crate::battle::runtime::SettlementReply)>,
    god_costs: [i64;4],
}

// 予約の省略と空配列は別物。空の予約でも検証用の戦闘として扱う。
fn battle_orders(
    snapshot: &Value,
    phone_surface: bool,
) -> Result<Option<Vec<kbcs_bridge::battle::PlanOrder>>> {
    use kbcs_bridge::battle::{PlanAction, PlanOrder};
    let Some(raw) = snapshot.get("battleOrders") else {
        ensure!(
            snapshot.get("battleOrdersVersion").is_none(),
            "出撃予約の命令配列がありません"
        );
        return Ok(None);
    };
    ensure!(!phone_surface, "出撃予約はPCでのみ利用できます");
    let version = match snapshot.get("battleOrdersVersion") {
        None => 1,
        Some(value) => value.as_u64().context("出撃予約のバージョンが不正です")?,
    };
    ensure!(matches!(version, 1 | 2), "未対応の出撃予約バージョンです");
    let entries = raw.as_array().context("出撃予約は配列で指定してください")?;
    ensure!(entries.len() <= 4096, "出撃予約は4096件までです");
    ensure!(
        entries.iter().all(Value::is_object),
        "出撃予約にはframeとslotまたはactionを指定してください"
    );
    // serdeの列挙型が受理し得るオブジェクト表現もここでは許可しない。
    ensure!(
        entries
            .iter()
            .all(|entry| entry.get("action").is_none_or(Value::is_string)),
        "出撃予約のactionは文字列で指定してください"
    );
    let orders: Vec<PlanOrder> =
        serde::Deserialize::deserialize(raw).context("出撃予約の形式が不正です")?;
    let slots = &snapshot["formation"]["slots"];
    let mut previous = 0;
    // 同じフレームの予約は入力順を保つ。並べ替えや重複除去は行わない。
    for (index, order) in orders.iter().enumerate() {
        let frame = match *order {
            PlanOrder::Deploy(order) => {
                ensure!(
                    (0..10).contains(&order.slot)
                        && slots.get(order.slot as usize).is_some_and(Value::is_object),
                    "出撃予約{}件目：キャラのいる編成枠（0〜9）を指定してください",
                    index + 1
                );
                order.frame
            }
            PlanOrder::Control { frame, action } => {
                ensure!(version == 2, "砲・スニャイパーの予約にはv2が必要です");
                if matches!(action, PlanAction::Sniper) {
                    ensure!(
                        snapshot["items"]["sniper"] == true,
                        "出撃予約{}件目：スニャイパーを選択してください",
                        index + 1
                    );
                }
                frame
            }
        };
        ensure!(
            (previous..=1_000_000).contains(&frame),
            "出撃予約{}件目：フレームは0〜1000000の昇順で指定してください",
            index + 1
        );
        previous = frame;
    }
    Ok(Some(orders))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct PhonePreparation<'a> {
    metadata: Value,
    prepared: &'a crate::battle::Prepared,
    continue_balance: Option<i64>,
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct BattleRequest {
    battle: kbcs_bridge::battle_screen::Request,
    scene: Option<crate::scene::Input>,
    #[serde(default)]
    cached: bool,
    #[serde(default)]
    packed: bool,
    #[serde(default)]
    compressed: bool,
}
struct BattleResult {
    frame: kbcs_bridge::battle_screen::Frame,
    core_ms: f64,
    packed: Option<(std::time::Instant, FrameCompression)>,
}

type Slot<T> = Arc<Mutex<Option<T>>>;
fn cache_slot<T>(cache: &Mutex<Cache<Slot<T>>>, key: String) -> Result<Slot<T>> {
    let mut cache = cache
        .lock()
        .map_err(|_| anyhow::anyhow!("キャッシュのロック失敗"))?;
    if let Some(slot) = cache.get(&key) {
        return Ok(slot.clone());
    }
    let slot = Arc::new(Mutex::new(None));
    cache.insert(key, slot.clone(), 0);
    Ok(slot)
}
pub fn dispatch(service: &Service, path: &str, job: impl FnOnce(Service, bool) + Send + 'static) {
    let workers = service.workers.clone();
    let service = service.clone();
    workers.submit(path, move |accepted| job(service, accepted));
}

// CLI の書き出しは論理パスのまま、表示用の画像だけを取得時の DB に固定する。
// 読み込み後に更新された場合、別版の画像を古い座標で切り出さない。
fn pin_property_atlas(value: &mut Value) {
    if value["propertyAtlas"]["path"] != "Image/img015.png" {
        return;
    }
    let Some((build, revision)) = value["buildId"]
        .as_str()
        .or_else(|| value["metadata"]["build_id"].as_str())
        .zip(
            value["revision"]
                .as_str()
                .or_else(|| value["metadata"]["revision"].as_str()),
        )
        .filter(|(build, revision)| !build.is_empty() && !revision.is_empty())
    else {
        return;
    };
    let query = url::form_urlencoded::Serializer::new(String::new())
        .append_pair("localBuild", build)
        .append_pair("localRevision", revision)
        .finish();
    value["propertyAtlas"]["path"] = json!(format!("Image/img015.png?{query}"));
}

#[test]
fn property_atlas_is_bound_to_its_catalog_snapshot() {
    for mut value in [
        json!({"buildId":"A & B","revision":"r1"}),
        json!({"metadata":{"build_id":"A & B","revision":"r1"}}),
    ] {
        value["propertyAtlas"] = json!({"path":"Image/img015.png"});
        pin_property_atlas(&mut value);
        assert_eq!(
            value["propertyAtlas"]["path"],
            "Image/img015.png?localBuild=A+%26+B&localRevision=r1"
        );
    }
    let mut missing = json!({"propertyAtlas":{"path":""}});
    pin_property_atlas(&mut missing);
    assert_eq!(missing["propertyAtlas"]["path"], "");
}

impl Service {
    #[cfg(any(windows, target_os = "macos"))]
    pub fn discard_recording_uploads(&self) {
        self.recordings.clear();
    }

    pub fn new(root: PathBuf, region: String, source: String) -> Self {
        Self {
            started: std::time::Instant::now(),
            // 同一プロセスの再読み込みと、WebViewの保存状態が残る再起動を区別する。
            launch_id: std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos(),
            updates: Arc::new(crate::updates::Manager::new(root.clone(), region.clone())),
            events: Arc::new(kbcs_data::event_schedule::Events::new(&root)),
            desktop: false,
            root,
            region,
            source,
            busy: Arc::new(AtomicBool::new(false)),
            progress: Arc::new(Mutex::new(Progress::default())),
            catalog: Arc::new(Mutex::new(Cache::new(128, 128 * 1024 * 1024))),
            scenes: Arc::new(Mutex::new(Cache::new(16, usize::MAX))),
            audio: Arc::new(Mutex::new(BTreeMap::new())),
            poses: Arc::new(Mutex::new(Cache::new(64, usize::MAX))),
            battles: Arc::new(Mutex::new(BTreeMap::new())),
            recordings: Arc::new(crate::recording::Recordings::default()),
            phone: Arc::new(crate::phone::Phone::default()),
            phone_surface: false,
            abyss: Arc::default(),
            persist_rewards: true,
            workers: Arc::new(crate::workers::Workers::new()),
            runtime: Arc::new(Mutex::new(crate::runtime::Monitor::default())),
        }
    }

    pub fn grant_launch_cat_food(&self) {
        if let Err(error) = kbcs_data::inventory::Store::open(&self.root)
            .and_then(|store| store.grant_launch_cat_food())
        {
            eprintln!("起動時のネコカンを保存できませんでした: {error:#}");
        }
    }

    pub fn start_updates(&self) {
        self.updates.start_polling();
    }

    pub fn phone_service(&self) -> Self {
        let mut service = self.clone();
        service.desktop = false;
        service.phone = Arc::new(self.phone.companion());
        service.phone_surface = true;
        service.battles = Arc::default();
        service
    }

    pub fn handle(&self, method: &str, path: &str, body: &[u8]) -> Reply {
        match self.route(method, path, body) {
            Ok(reply) => reply,
            Err(error) => Reply::error(error),
        }
    }

    fn scene_reply(
        &self,
        input: &crate::scene::Input,
        battle: Option<BattleResult>,
    ) -> Result<Reply> {
        let current = kbcs_data::store::current_path(&self.root, &self.region)?;
        let key = format!("{}:{}", current.display(), input.key());
        let slot = cache_slot(&self.scenes, key)?;
        let mut cached = slot
            .lock()
            .map_err(|_| anyhow::anyhow!("描画状態のロック失敗"))?;
        if cached.is_none() {
            // 同じsnapshotの読取専用接続はシーンと共用し、毎F開き直さない。
            let database = Database::open_path(&current)?;
            let scene = crate::scene::Scene::new(&database, input)?;
            *cached = Some((database, scene));
        }
        let (database, scene) = cached.as_mut().unwrap();
        let reply = scene.draw(database, input).and_then(|frame| match battle {
            Some(battle) => Reply::battle(
                BattleFrame {
                    battle: battle.frame,
                    scene: Some(frame),
                    core_ms: battle.core_ms,
                    runtime: None,
                    replay_checkpoint: None,
                    replay_trace: None,
                    preview: None,
                },
                battle.packed,
                false,
            ),
            None => Reply::serialized(&frame),
        });
        if reply.is_err() {
            *cached = None;
        }
        reply
    }

    fn battle_slot(&self, id: &str) -> Result<BattleSlot> {
        self.battles
            .lock()
            .map_err(|_| anyhow::anyhow!("戦闘ロック失敗"))?
            .get(id)
            .cloned()
            .context("戦闘が終了しています")
    }

    fn route(&self, method: &str, path: &str, body: &[u8]) -> Result<Reply> {
        let url = url::Url::parse(&format!("http://kbcs.localhost{path}"))?;
        let path = url.path();
        match (path, method) {
            ("/api/abyss", "GET") => return Ok(Reply::json(crate::abyss::configuration())),
            ("/api/abyss/catalog", "GET") => {
                let database = Database::open(&self.root, "jp")?;
                return Ok(Reply::json(crate::abyss::catalog(&database)?));
            }
            ("/api/abyss/route", "GET") => {
                let seed = url.query_pairs().find(|(key, _)| key == "seed").context("シードを入力してください")?.1;
                return Ok(Reply::json(crate::abyss::route(&seed)?));
            }
            ("/api/abyss/search", _) => {
                let seed_page = url.query_pairs().find(|(key, _)| key == "seedPage")
                    .map(|(_, value)| value.parse()).transpose()?.unwrap_or(0);
                return Ok(Reply::json(self.abyss.handle(method, body, seed_page)?));
            }
            _ => (),
        }
        if matches!(path, "/api/events/schedule" | "/api/events/schedule/refresh") {
            let refresh = path.ends_with("/refresh");
            ensure!(body.is_empty() && ((!refresh && method == "GET") ||
                (refresh && method == "POST" && !self.phone_surface)),
                "イベントスケジュール取得の方法が不正です");
            let mut region = None;
            for (key, value) in url.query_pairs() {
                ensure!(key == "region" && region.is_none() &&
                    matches!(value.as_ref(), "jp" | "en" | "kr" | "tw"),
                    "イベントスケジュールの地域が不正です");
                region = Some(value);
            }
            return Reply::serialized(&self.events.view(region.as_deref().unwrap_or(&self.region), refresh));
        }
        if path == "/api/phone" {
            ensure!(
                self.desktop,
                "スマホ接続はKBCSデスクトップ版で使えます"
            );
            match method {
                "POST" => self.phone.start(self)?,
                "DELETE" => self.phone.stop(),
                "GET" => (),
                _ => anyhow::bail!("スマホ接続の操作が不正です"),
            }
            return Ok(Reply::json(self.phone.status()));
        }
        if path == "/api/phone/battle" {
            ensure!(
                self.desktop && method == "GET",
                "PCの戦闘表示から確認してください"
            );
            let known = url
                .query_pairs()
                .find(|(key, _)| key == "known")
                .map(|(_, id)| id);
            return Ok(Reply::json(self.phone.battle.status(known.as_deref())));
        }
        if path == "/api/phone/control" {
            ensure!(
                self.desktop && method == "POST" && body.len() <= 1_000_000,
                "スマホへの操作が不正です"
            );
            ensure!(
                self.phone.status()["paired"] == true,
                "スマホが接続されていません"
            );
            self.phone.battle.command(serde_json::from_slice(body)?)?;
            return Ok(Reply::json(json!({"accepted":true})));
        }
        if path == "/api/phone/inspect" {
            ensure!(
                self.desktop && method == "POST" && body.len() <= 4096,
                "スマホの戦闘表示要求が不正です"
            );
            let id = url
                .query_pairs()
                .find(|(key, _)| key == "session")
                .context("戦闘IDなし")?
                .1;
            return Ok(Reply::json(
                self.phone
                    .battle
                    .observe(&id, serde_json::from_slice(body)?),
            ));
        }
        if path == "/api/phone/failure" {
            ensure!(
                self.phone_surface && method == "POST" && body.len() <= 4096,
                "スマホの戦闘通知が不正です"
            );
            let value: String = serde_json::from_slice(body)?;
            self.phone.battle.fail(&value);
            return Ok(Reply::json(json!({"accepted":true})));
        }
        if path == "/api/phone/sample" || path == "/api/phone/settle" {
            ensure!(self.phone_surface && method == "POST", "スマホの戦闘通知が不正です");
            let id = url.query_pairs().find(|(key, _)| key == "session").context("戦闘IDなし")?.1;
            let battle = self.battles.lock().unwrap().get(id.as_ref()).cloned()
                .context("スマホの戦闘が終了しています")?;
            let mut battle = battle.lock().unwrap();
            ensure!(battle.session.is_none(), "スマホ端末の戦闘ではありません");
            if path == "/api/phone/sample" {
                ensure!(body.len() <= 262144, "スマホの監視データが大きすぎます");
                let sample: Value = serde_json::from_slice(body)?;
                ensure!(sample["state"].is_object() && sample["runtime"].is_object(), "監視データが不正です");
                self.phone.battle.publish(&id, sample);
                return Ok(Reply::json(json!({"accepted":true})));
            }
            ensure!(body.len() <= 4096, "スマホの戦闘結果が不正です");
            use crate::battle::runtime::{Settlement, SettlementReply};
            let reply = match serde_json::from_slice(body)? {
                Settlement::God { attempt, .. } | Settlement::Continue { attempt } => {
                    let requested: Settlement=serde_json::from_slice(body)?;
                    let god=match requested { Settlement::God{power,..} =>Some(power),_=>None };
                    let cost=god.map(|i| battle.god_costs.get(usize::from(i)).copied().unwrap_or(0));
                    ensure!(cost.is_none_or(|n|n>0),"神様を使用できない戦闘です");

                    if let Some((last, reply)) = &battle.payment {
                        if *last == attempt {
                            ensure!(reply.god==god,"決済の種別が一致しません");
                            return Reply::serialized(reply);
                        }
                        ensure!(last.checked_add(1) == Some(attempt), "復活要求の順番が不正です");
                    } else {
                        ensure!(attempt == 1, "復活要求の順番が不正です");
                    }
                    let payment = if let Some(cost)=cost {battle.receipt.spend_god_cat_food(cost)}
                        else {battle.receipt.spend_continue_cat_food()};
                    let reply = SettlementReply {
                        god,
                        paid: Some(payment.as_ref().is_ok_and(|&paid| paid)),
                        balance: battle.receipt.cat_food_display().ok(),
                        error: payment.err().map(|error| format!("ネコカンを消費できませんでした。{error:#}")),
                        receipt: None,
                    };
                    let result = Reply::serialized(&reply);
                    battle.payment = Some((attempt, reply));
                    return result;
                }
                Settlement::Reward { outcome, rewards } => {
                    ensure!(outcome.mode != 0 && rewards.ready != 0, "戦闘結果が不正です");
                    battle.receipt.settle(&outcome, || Ok(rewards));
                    SettlementReply { paid: None, god: None, balance: None, error: battle.receipt.error.clone(), receipt: battle.receipt.saved.clone() }
                }
            };
            return Reply::serialized(&reply);
        }
        if self.phone_surface && method == "GET" && let Some(name) = path.strip_prefix("/phone-runtime/") {
            let mime = match name {
                "kbcs-phone.mjs" => "text/javascript; charset=utf-8",
                "kbcs_phone.wasm" => "application/wasm",
                _ => return Ok(Reply { status: 404, mime: "text/plain", bytes: Vec::new() }),
            };
            return Ok(PHONE_RUNTIME.get_file(name).map_or(
                Reply { status: 404, mime, bytes: Vec::new() },
                |file| Reply { status: 200, mime, bytes: file.contents().to_vec() },
            ));
        }
        if path == "/api/battle-recording" {
            return Ok(Reply::json(self.recordings.handle(method, &url, body)?));
        }
        if path == "/api/storage" {
            let query = url.query_pairs().collect::<BTreeMap<_, _>>();
            let relative = query.get("path").map_or("", |v| v.as_ref());
            if method == "DELETE" {
                ensure!(
                    !self.busy.load(Ordering::SeqCst) && !self.updates.busy.load(Ordering::SeqCst),
                    "更新・検査中です"
                );
                ensure!(
                    self.battles.lock().unwrap().is_empty(),
                    "戦闘を終了してから削除してください"
                );
                let _update = kbcs_data::releases::lock(&self.root.join("update.lock"))?;
                let _download = kbcs_data::releases::lock(&self.root.join("download.lock"))?;
                kbcs_data::maintenance::delete(&self.root, relative)?;
                self.catalog.lock().unwrap().clear();
                self.scenes.lock().unwrap().clear();
                self.poses.lock().unwrap().clear();
                return Ok(Reply::json(json!({"deleted":true})));
            }
            ensure!(method == "GET", "GETが必要です");
            return Ok(Reply::json(
                if query.get("inspect").is_some_and(|v| v == "1") {
                    kbcs_data::maintenance::inspect(&self.root, relative)?
                } else {
                    kbcs_data::maintenance::browse(&self.root, relative)?
                },
            ));
        }
        if path == "/api/data/summary" {
            ensure!(method == "GET", "GETが必要です");
            let mut summary = kbcs_data::maintenance::summary(&self.root, &self.region)?;
            pin_property_atlas(&mut summary);
            return Ok(Reply::json(summary));
        }
        if path == "/api/data/verify" {
            ensure!(
                method == "POST" && !self.updates.busy.load(Ordering::SeqCst),
                "更新中は検査できません"
            );
            ensure!(
                self.busy
                    .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                    .is_ok(),
                "処理中です"
            );
            *self.progress.lock().unwrap() = Progress {
                message: "整合性を検査しています".into(),
                ..Default::default()
            };
            let service = self.clone();
            std::thread::spawn(move || {
                let result =
                    kbcs_data::maintenance::verify(&service.root, &service.region, |message| {
                        service.progress.lock().unwrap().message = message;
                    });
                let mut progress = service.progress.lock().unwrap();
                match result {
                    Ok(value) => {
                        progress.message = verification_message(&value).into();
                        progress.verification = Some(value);
                    }
                    Err(error) => progress.error = Some(format!("{error:#}")),
                };
                service.busy.store(false, Ordering::SeqCst);
            });
            return Ok(Reply::json(json!({"accepted":true})));
        }
        if path == "/api/desktop-shortcut" {
            ensure!(
                method == "POST" && self.desktop && (body.is_empty() || body == b"{}"),
                "デスクトップ版から操作してください"
            );
            return Reply::serialized(&crate::shortcut::create(&self.root)?);
        }
        if path == "/api/system" {
            ensure!(method == "GET", "GETが必要です");
            let runtime = self.route("GET", "/api/runtime", &[])?;
            return Ok(Reply::json(
                json!({"version":env!("CARGO_PKG_VERSION"),"abi":kbcs_bridge::abi_version(),"ruleset":kbcs_bridge::ruleset_version(),"platform":crate::runtime::system(),"uptimeSeconds":self.started.elapsed().as_secs(),"desktop":self.desktop,"region":self.region,"data":kbcs_data::maintenance::summary(&self.root,&self.region)?,"runtime":serde_json::from_slice::<Value>(&runtime.bytes)?,"activeBattles":self.battles.lock().unwrap().len(),"updates":self.updates.status(self.desktop)}),
            ));
        }
        if path == "/api/updates" {
            ensure!(method == "GET", "GETが必要です");
            return Ok(Reply::json(self.updates.status(self.desktop)));
        }
        if path == "/api/updates/startup" {
            ensure!(method == "POST", "POSTが必要です");
            return Ok(Reply::json(json!({"claimed":self.updates.claim_startup()})));
        }
        if path == "/api/updates/acknowledge-app" {
            ensure!(
                method == "POST" && body.len() <= 1024,
                "更新通知の応答が不正です"
            );
            let value: Value = serde_json::from_slice(body)?;
            self.updates
                .acknowledge_app_notice(value["tag"].as_str().context("本体のタグがありません")?);
            return Ok(Reply::json(json!({"accepted":true})));
        }
        if path == "/api/updates/dismiss-restart" {
            ensure!(
                method == "POST" && self.desktop,
                "本体の更新確認はKBCSアプリで実行してください"
            );
            self.updates.dismiss_restart();
            return Ok(Reply::json(json!({"accepted":true})));
        }
        if path == "/api/updates/check" {
            ensure!(method == "POST", "POSTが必要です");
            self.updates.check(false);
            return Ok(Reply::json(json!({"accepted":true})));
        }
        if path == "/api/updates/download" {
            ensure!(method == "POST" && body.len() <= 1024, "更新要求が不正です");
            ensure!(!self.busy.load(Ordering::SeqCst), "取り込み中です");
            let input: Value = serde_json::from_slice(body)?;
            self.updates
                .start(input["kind"].as_str().context("更新対象がありません")?)?;
            return Ok(Reply::json(json!({"accepted":true})));
        }
        if path == "/api/updates/apply" {
            ensure!(
                method == "POST" && self.desktop,
                "本体の再起動はKBCSアプリで実行してください"
            );
            self.updates.apply()?;
            return Ok(Reply::json(json!({"restart":true})));
        }
        if path == "/api/runtime" {
            let mut value = self
                .runtime
                .lock()
                .map_err(|_| anyhow::anyhow!("計測のロック失敗"))?
                .sample();
            value["workers"] = self.workers.summary();
            value["caches"] = json!({"scene":self.scenes.lock().unwrap().summary(),"model":self.poses.lock().unwrap().summary(),"catalog":self.catalog.lock().unwrap().summary()});
            return Ok(Reply::json(value));
        }
        if path == "/api/battle-options" {
            ensure!(
                method == "GET" || method == "PUT",
                "戦闘設定の操作が不正です"
            );
            ensure!(body.len() <= 1024, "戦闘設定が大きすぎます");
            let update = if method == "PUT" {
                Some(serde_json::from_slice(body)?)
            } else {
                None
            };
            return Reply::serialized(&kbcs_data::battle_options::access(&self.root, update)?);
        }
        if path == "/api/inventory" {
            ensure!(method == "GET" || method == "PUT", "持ち物の操作が不正です");
            ensure!(body.len() <= 1024, "持ち物の入力が大きすぎます");
            let store = kbcs_data::inventory::Store::open(&self.root)?;
            if method == "PUT" {
                store.update_display(&serde_json::from_slice(body)?)?;
            }
            return Ok(Reply::json(
                json!({"items":store.items()?,"characters":store.characters()?}),
            ));
        }
        if path == "/api/battle-popup" {
            ensure!(
                method == "POST" && body.len() <= 16384,
                "通知配置の入力が不正です"
            );
            return Reply::serialized(&crate::battle::runtime::popup_layouts(body)?);
        }
        if path == "/api/inventory/catalog" {
            ensure!(method == "GET", "持ち物の操作が不正です");
            return Ok(Reply::json(kbcs_data::inventory::catalog(
                &Database::open(&self.root, &self.region)?,
            )?));
        }
        if path == "/api/battle-replay-capabilities" {
            ensure!(method == "GET" && body.is_empty(), "リプレイ情報はGETで取得してください");
            let meta = Database::open(&self.root, &self.region)?.metadata()?;
            let version = meta.get("version").context("DBの版がありません")?;
            let build = meta.get("build_id").context("DBのビルドIDがありません")?;
            let revision = meta.get("revision").context("DBの原本識別がありません")?;
            let surface = if !self.phone_surface {
                "desktop"
            } else if PHONE_RUNTIME.get_file("kbcs_phone.wasm").is_some() {
                "phone-wasm"
            } else {
                "phone-http"
            };
            return Ok(Reply::json(json!({
                "schemaVersion": 1, "engine": REPLAY_ENGINE, "dataVersion": version,
                "buildId": build, "dataRevision": revision, "region": self.region, "surface": surface
            })));
        }
        if path == "/api/battle-session" {
            if method == "DELETE" {
                let id = url
                    .query_pairs()
                    .find(|(key, _)| key == "session")
                    .context("戦闘IDなし")?
                    .1
                    .into_owned();
                self.battles
                    .lock()
                    .map_err(|_| anyhow::anyhow!("戦闘ロック失敗"))?
                    .remove(&id);
                if self.phone_surface {
                    self.phone.battle.close(&id);
                }
                return Ok(Reply::json(json!({"closed":true})));
            }
            ensure!(
                method == "POST" && body.len() <= 1_000_000,
                "戦闘開始入力が不正です"
            );
            let mode = replay_mode(&url)?;
            let replay = mode.is_some();
            let request: crate::battle::Start = serde_json::from_slice(body)?;
            let orders = battle_orders(&request.snapshot, self.phone_surface)?;
            let id = request.scene.session.clone();
            let phone_start = self
                .phone_surface
                .then(|| (self.phone.battle.generation(), request.snapshot.clone()));
            ensure!(!id.is_empty() && id.len() <= 128, "戦闘ID不正");
            let snapshot_lock = kbcs_data::releases::pin_snapshot(&self.root)?;
            if replay {
                let meta = Database::open(&self.root, &self.region)?.metadata()?;
                let mut revisions = url.query_pairs().filter(|(key, _)| key == "revision");
                ensure!(
                    meta.get("revision").is_some_and(|revision|
                        revisions.next().is_some_and(|(_, value)| value.as_ref() == revision))
                        && revisions.next().is_none(),
                    "記録時のDB原本と一致しません"
                );
            }
            let (prepared, receipt) = crate::battle::Session::prepare(
                &self.root,
                &self.region,
                request,
                // 予約戦闘の報酬・クリア数はメモリ内に限り、所持数に反映しない。
                self.persist_rewards && orders.is_none() && !replay,
                replay,
            )?;
            if replay {
                // 記録・再生は毎回同じ公開可能な初期値。実ユーザーの所持品は参照しない。
                receipt.initialize_replay_balance(prepared.data.god_costs().iter().any(|&cost|cost>0))?;
            }
            let textures = prepared.scene.textures().to_vec();
            let god_costs=prepared.data.god_costs();
            let title = prepared.data.title.clone();
            let active_combos = prepared.data.active_combo_ids();
            let inspection_assets = prepared.data.inspection_assets()?;
            let audio = json!({"se":prepared.data.stage_sounds,"music":prepared.data.stage_music});
            let local = self.phone_surface
                && url.query_pairs().any(|(key, value)| key == "local" && value == "1")
                && PHONE_RUNTIME.get_file("kbcs_phone.wasm").is_some();
            let local_reply = if local {
                Some(Reply {
                    status: 200,
                    mime: "application/x-kbcs-battle-setup",
                    bytes: serde_json::to_vec(&PhonePreparation {
                        metadata: json!({"session":id,"textures":textures,"title":title,"audio":audio,"activeComboIds":active_combos,"replayObservation":replay,"replayMode":mode}),
                        prepared: &prepared,
                        continue_balance: receipt.cat_food_display().ok(),
                    })?,
                })
            } else {
                None
            };
            let mut session = (!local).then(|| prepared.start()).transpose()?;
            if let Some(orders) = orders {
                session
                    .as_mut()
                    .context("出撃予約はPCでのみ利用できます")?
                    .core
                    .set_plan_orders(&orders)
                    .map_err(|code| anyhow::anyhow!("出撃予約を登録できませんでした: {code}"))?;
            }
            if let Some(session) = session.as_mut() {
                session.set_god_balance(receipt.cat_food_display().ok())?;
            }
            let checkpoint = if replay && let Some(session) = session.as_mut() {
                session.set_replay_observation(true, false)?;
                Some(session.replay_checkpoint()?)
            } else {
                None
            };
            let mut battles = self
                .battles
                .lock()
                .map_err(|_| anyhow::anyhow!("戦闘ロック失敗"))?;
            ensure!(
                battles.len() < 8 && !battles.contains_key(&id),
                "戦闘を閉じてから開始してください"
            );
            let mut reply = if let Some((generation, snapshot)) = phone_start {
                self.phone.battle.register(generation, id.clone(), json!({"snapshot":snapshot,"textures":textures,"inspectionAssets":inspection_assets}), local)?;
                if let Some(reply) = local_reply {
                    battles.insert(id, Arc::new(Mutex::new(HostBattle {_snapshot: snapshot_lock, session, receipt, replay, payment: None, god_costs})));
                    return Ok(reply);
                }
                json!({"session":id,"textures":textures,"title":title,"audio":audio,"activeComboIds":active_combos})
            } else {
                let stats = session.as_ref().context("戦闘の開始失敗")?.stats(false)?;
                json!({"session":id,"runtime":stats,"textures":textures,"title":title,"inspectionAssets":inspection_assets,"activeComboIds":active_combos})
            };
            if let Some(checkpoint) = checkpoint {
                reply["replayCheckpoint"] = serde_json::to_value(checkpoint)?;
            }
            battles.insert(id, Arc::new(Mutex::new(HostBattle {_snapshot: snapshot_lock, session, receipt, replay, payment: None, god_costs})));
            return Ok(Reply::json(reply));
        }
        if path == "/api/battle-session/plan" {
            ensure!(!self.phone_surface, "出撃履歴はPCでのみ利用できます");
            ensure!(method == "GET" && body.is_empty(), "出撃履歴はGETで取得してください");
            let mut ids = url.query_pairs().filter(|(key, _)| key == "session");
            let id = ids.next().context("戦闘IDなし")?.1;
            ensure!(!id.is_empty() && id.len() <= 128 && ids.next().is_none(), "戦闘ID不正");
            let battle = self.battle_slot(&id)?;
            let history = {
                let host = battle
                    .lock()
                    .map_err(|_| anyhow::anyhow!("戦闘更新ロック失敗"))?;
                let session = host.session.as_ref().context("戦闘が終了しています")?;
                session
                    .core
                    .plan_history()
                    .map_err(|code| anyhow::anyhow!("出撃履歴を読み込めませんでした: {code}"))?
            };
            return Reply::serialized(&history);
        }
        if path == "/api/battle-session/input" {
            ensure!(
                method == "POST" && body.len() <= 1024,
                "戦闘キー入力が不正です"
            );
            let request: crate::battle::runtime::KeyInput = serde_json::from_slice(body)?;
            let session = self.battle_slot(&request.session)?;
            let mut session = session
                .lock()
                .map_err(|_| anyhow::anyhow!("戦闘更新ロック失敗"))?;
            let session = session.session.as_mut().context("戦闘が終了しています")?;
            return Ok(Reply::json(session.input(request)?));
        }
        if path == "/api/battle-session/frame" {
            let started = std::time::Instant::now();
            ensure!(
                method == "POST" && body.len() <= 32768,
                "戦闘入力が不正です"
            );
            let mut request: crate::battle::Request = serde_json::from_slice(body)?;
            let observation = self
                .phone_surface
                .then(|| self.phone.battle.query(&request.session))
                .flatten();
            let session = self.battle_slot(&request.session)?;
            let mut session = session
                .lock()
                .map_err(|_| anyhow::anyhow!("戦闘更新ロック失敗"))?;
            let HostBattle { session, receipt, replay, .. } = &mut *session;
            let observation = if *replay { None } else { observation };
            let session = session.as_mut().context("戦闘が終了しています")?;
            let mut frame = session.frame(&mut request, observation.as_ref(), started, |session| session.settle(receipt))?;
            if self.phone_surface && observation.is_some() {
                let scene = frame.scene.as_ref().unwrap();
                let pose = frame.preview.and_then(|[start, end]| scene.commands.get(start..end));
                let runtime = frame.runtime.as_mut().unwrap();
                self.phone.battle.publish(&request.session, json!({"state":frame.battle.state,"runtime":runtime,
                    "coreMs":frame.core_ms,"pose":pose,"phoneStats":request.phone_stats,"sceneMs":scene.compute_ms}));
                for key in ["inspection", "focusedActor"] {
                    runtime.as_object_mut().unwrap().remove(key);
                }
            }
            if self.phone_surface && request.packed {
                return Ok(Reply {
                    status: 200,
                    mime: "application/x-kbcs-battle-frame",
                    bytes: crate::battle::runtime::encode_mobile(frame, started)?,
                });
            }
            let visible_only = request.viewport_only();
            if visible_only
                && let Some(scene) = &mut frame.scene
            {
                let before = scene.commands.len();
                crate::battle_wire::retain_visible_quads(
                    &mut scene.commands,
                    scene.layout.viewport_width,
                    &mut frame.preview,
                );
                if let Some(metrics) = &mut scene.draw_metrics {
                    metrics.culled_commands += before - scene.commands.len();
                }
            }
            if let Some(range) = frame.preview {
                frame.runtime.as_mut().unwrap()["focusedDrawRange"] = json!(range);
            }
            let compression = match (self.desktop, request.compressed, visible_only) {
                #[cfg(target_os = "windows")]
                (true, true, true) => FrameCompression::LargeDesktop,
                (false, true, _) | (true, true, false) => FrameCompression::Http,
                _ => FrameCompression::Raw,
            };
            return Reply::battle(
                frame,
                request.packed.then_some((started, compression)),
                visible_only,
            );
        }
        if path == "/api/battle-screen" {
            ensure!(
                method == "POST" && body.len() <= 16384,
                "戦闘画面の入力が不正です"
            );
            let request: kbcs_bridge::battle_screen::Request = serde_json::from_slice(body)?;
            let result = kbcs_bridge::battle_screen::frame(&request)
                .map_err(|code| anyhow::anyhow!("戦闘画面の入力・計算エラー: {code}"))?;
            return Reply::serialized(&result);
        }
        if path == "/api/battle-frame" {
            let request_started = std::time::Instant::now();
            ensure!(
                method == "POST" && body.len() <= 32768,
                "戦闘フレームの入力が不正です"
            );
            let mut request: BattleRequest = serde_json::from_slice(body)?;
            let started = std::time::Instant::now();
            let battle = kbcs_bridge::battle_screen::frame(&request.battle)
                .map_err(|code| anyhow::anyhow!("戦闘画面の入力・計算エラー: {code}"))?;
            let core_ms = started.elapsed().as_secs_f64() * 1000.;
            let compression = if request.compressed {
                FrameCompression::Http
            } else {
                FrameCompression::Raw
            };
            let packed = request.packed.then_some((request_started, compression));
            if request.cached && battle.state.rows == request.battle.state.rows {
                request.scene = None;
            }
            if let Some(scene) = &mut request.scene {
                // 確定した論理F・段数を描く。未来の背景を先読みして乱数を進めない。
                scene.frame = battle.state.frame;
                scene.battle_rows = battle.state.rows;
                scene.viewport_width = request.battle.config.viewport_width;
                return self.scene_reply(
                    scene,
                    Some(BattleResult {
                        frame: battle,
                        core_ms,
                        packed,
                    }),
                );
            }
            return Reply::battle(
                BattleFrame {
                    battle,
                    scene: None,
                    core_ms,
                    runtime: None,
                    replay_checkpoint: None,
                    replay_trace: None,
                    preview: None,
                },
                packed,
                false,
            );
        }
        if path == "/api/battle-info" {
            ensure!(
                method == "POST" && body.len() <= 65536,
                "キャラ情報の入力が不正です"
            );
            let input: Vec<kbcs_bridge::interface::UnitInfoInput> = serde_json::from_slice(body)?;
            ensure!(input.len() <= 10, "キャラ情報の件数が不正です");
            let result = input
                .iter()
                .map(kbcs_bridge::interface::unit_info)
                .collect::<Result<Vec<_>, _>>()
                .map_err(|code| anyhow::anyhow!("キャラ情報の配置: {code}"))?;
            return Ok(Reply::json(serde_json::to_value(result)?));
        }
        if path == "/api/combo-layout" {
            ensure!(method == "GET", "GETが必要です");
            let width = url
                .query_pairs()
                .find(|(key, _)| key == "width")
                .map(|(_, value)| value.parse::<i32>())
                .transpose()?
                .unwrap_or(1188);
            let rows = [false, true]
                .into_iter()
                .map(|grouped| {
                    (0..4)
                        .map(|row| kbcs_bridge::interface::combo_row(width, row, grouped))
                        .collect::<Result<Vec<_>, _>>()
                })
                .collect::<Result<Vec<_>, _>>()
                .map_err(|code| anyhow::anyhow!("コンボ配置: {code}"))?;
            let popup = (0..5)
                .map(|phase| kbcs_bridge::interface::combo_dialog(width, phase))
                .collect::<Result<Vec<_>, _>>()
                .map_err(|code| anyhow::anyhow!("コンボ確認窓の配置: {code}"))?;
            return Ok(Reply::json(json!({"rows":rows,"popup":popup})));
        }
        if path == "/api/combo-plan" {
            ensure!(
                method == "POST" && body.len() <= 1_000_000,
                "コンボ入力が不正です"
            );
            #[derive(serde::Deserialize)]
            #[serde(deny_unknown_fields)]
            struct PlanRequest {
                combos: Vec<kbcs_bridge::interface::ComboDefinition>,
                selection: kbcs_bridge::interface::ComboSelection,
            }
            let input: PlanRequest = serde_json::from_slice(body)?;
            let result = kbcs_bridge::interface::combo_plan(&input.combos, &input.selection)
                .map_err(|code| anyhow::anyhow!("コンボ自動セット: {code}"))?;
            return Ok(Reply::json(serde_json::to_value(result)?));
        }
        if path == "/api/battle-fixed-formation" {
            ensure!(method == "POST" && body.len() <= 65536, "固定編成の入力が不正です");
            let db = Database::open(&self.root, &self.region)?;
            return Ok(Reply::json(crate::battle::fixed::preview(&db, &self.region, &serde_json::from_slice(body)?)?));
        }
        if path == "/api/battle-support" {
            ensure!(
                method == "POST" && body.len() <= 4096,
                "戦闘補助の入力が不正です"
            );
            let input: kbcs_bridge::battle_support::CastleInput = serde_json::from_slice(body)?;
            let result = kbcs_bridge::battle_support::castle(&input)
                .map_err(|code| anyhow::anyhow!("城体力の入力・計算エラー: {code}"))?;
            return Ok(Reply::json(serde_json::to_value(result)?));
        }
        if path == "/api/deployment" {
            ensure!(
                method == "POST" && body.len() <= 65536,
                "出撃制限の入力が不正です"
            );
            #[derive(serde::Deserialize)]
            #[serde(deny_unknown_fields)]
            struct DeploymentRequest {
                costs: Vec<kbcs_bridge::battle_support::DeployCostInput>,
                checks: Vec<kbcs_bridge::battle_support::DeploymentInput>,
            }
            let input: DeploymentRequest = serde_json::from_slice(body)?;
            ensure!(
                input.costs.len() <= 10 && input.checks.len() <= 20,
                "出撃制限の件数が不正です"
            );
            let costs = input
                .costs
                .iter()
                .map(kbcs_bridge::battle_support::deploy_cost)
                .collect::<Result<Vec<_>, _>>()
                .map_err(|code| anyhow::anyhow!("生産コストの入力エラー: {code}"))?;
            let checks = input
                .checks
                .iter()
                .map(|check| {
                    let mut check = check.clone();
                    check.cost = *costs
                        .get(check.slot as usize)
                        .context("出撃枠のコストがありません")?;
                    kbcs_bridge::battle_support::deployment(&check)
                        .map_err(|code| anyhow::anyhow!("出撃制限の入力エラー: {code}"))
                })
                .collect::<Result<Vec<_>>>()?;
            return Ok(Reply::json(json!({"costs":costs,"checks":checks})));
        }
        if path == "/api/formations" {
            let store = kbcs_data::formations::Store::open(&self.root)?;
            if method == "POST" {
                ensure!(body.len() <= 1_000_000, "編成ファイルが大きすぎます");
                let input: kbcs_data::formations::WriteInput = serde_json::from_slice(body)?;
                if url
                    .query_pairs()
                    .any(|(key, value)| key == "restore" && value == "1")
                {
                    return Ok(Reply::json(store.restore(&self.region, &input)?));
                }
                return Ok(Reply::json(store.write(&self.region, &input)?));
            }
            ensure!(method == "GET", "未対応の編成操作です");
            let query = url.query_pairs().collect::<BTreeMap<_, _>>();
            if query.get("list").is_some_and(|value| value == "1") {
                return Ok(Reply::json(store.list(&self.region)?));
            }
            let current = query.get("current").map(|v| v.parse::<i64>()).transpose()?;
            let direction = query
                .get("direction")
                .map(|v| v.parse::<i32>())
                .transpose()?
                .unwrap_or(0);
            return Ok(Reply::json(store.read(&self.region, current, direction)?));
        }
        if path == "/api/formation-equipment" {
            let database = Database::open(&self.root, &self.region)?;
            if method == "POST" {
                ensure!(body.len() <= 8192, "キャラ設定が大きすぎます");
                let member: kbcs_data::formations::Member = serde_json::from_slice(body)?;
                let catalog = kbcs_data::equipment::Catalog::read(&database)?;
                let form = member.effective_form(&database, &self.region)?;
                let talents =
                    kbcs_data::talents::read(&database.connection, &self.region, member.unit_id)?;
                let eligible = catalog.eligibility(&member, &form, &talents)?;
                return Ok(Reply::json(serde_json::to_value(
                    catalog.selection(&eligible),
                )?));
            }
            ensure!(method == "GET", "GETが必要です");
            return Ok(Reply::json(kbcs_data::stages::equipment_catalog(
                &database,
            )?));
        }
        if path == "/api/unit-detail-calculation" {
            ensure!(method == "POST" && body.len() <= 32768, "キャラ詳細の計算入力が不正です");
            let database = Database::open(&self.root, &self.region)?;
            return Ok(Reply::json(crate::battle::detail(
                &database, &self.region, serde_json::from_slice(body)?,
            )?));
        }
        if path == "/api/enemy-detail-action" {
            ensure!(method == "POST" && body.len() <= 4096, "敵詳細の計算入力が不正です");
            let database = Database::open(&self.root, &self.region)?;
            return Ok(Reply::json(crate::battle::enemy_action(
                &database, &self.region, serde_json::from_slice(body)?,
            )?));
        }
        if path == "/api/calculate" {
            ensure!(method == "POST", "POSTが必要です");
            ensure!(body.len() <= 1_000_000, "計算入力が大きすぎます");
            let value: Value = serde_json::from_slice(body)?;
            ensure!(
                value
                    .as_object()
                    .is_some_and(|object| object.keys().all(|key| [
                        "rewardPolicies",
                        "stats",
                        "enemyStats",
                        "legendRewards",
                        "unitDamage",
                        "enemyDamage",
                        "metalKiller",
                        "poison",
                        "legendExperience",
                        "stageExperience",
                        "materialDrops"
                    ]
                    .contains(&key.as_str()))),
                "未対応の計算項目です"
            );
            let policies: Vec<kbcs_bridge::reward::PolicyInput> = serde_json::from_value(
                value
                    .get("rewardPolicies")
                    .cloned()
                    .unwrap_or_else(|| json!([])),
            )?;
            ensure!(policies.len() <= 128, "報酬条件が多すぎます");
            let policies = policies
                .iter()
                .map(|input| {
                    kbcs_bridge::reward::policy(input)
                        .map_err(|code| anyhow::anyhow!("報酬条件の入力不正: {code}"))
                })
                .collect::<Result<Vec<_>>>()?;
            let statistics: Vec<kbcs_bridge::StatInput> =
                serde_json::from_value(value.get("stats").cloned().unwrap_or_else(|| json!([])))?;
            let enemy_statistics: Vec<kbcs_bridge::enemy::Calculation> = serde_json::from_value(
                value
                    .get("enemyStats")
                    .cloned()
                    .unwrap_or_else(|| json!([])),
            )?;
            let rewards: Vec<kbcs_bridge::reward::Input> = serde_json::from_value(
                value
                    .get("legendRewards")
                    .cloned()
                    .unwrap_or_else(|| json!([])),
            )?;
            let unit_damage: Vec<kbcs_bridge::DamageInput> = serde_json::from_value(
                value
                    .get("unitDamage")
                    .cloned()
                    .unwrap_or_else(|| json!([])),
            )?;
            let enemy_damage: Vec<kbcs_bridge::DamageInput> = serde_json::from_value(
                value
                    .get("enemyDamage")
                    .cloned()
                    .unwrap_or_else(|| json!([])),
            )?;
            let metal_killer: Vec<kbcs_bridge::MetalKillerInput> = serde_json::from_value(
                value
                    .get("metalKiller")
                    .cloned()
                    .unwrap_or_else(|| json!([])),
            )?;
            let poison: Vec<kbcs_bridge::PoisonInput> =
                serde_json::from_value(value.get("poison").cloned().unwrap_or_else(|| json!([])))?;
            let experience: Vec<kbcs_bridge::experience::Input> = serde_json::from_value(
                value
                    .get("legendExperience")
                    .cloned()
                    .unwrap_or_else(|| json!([])),
            )?;
            let stage_experience: Vec<kbcs_bridge::experience::StageInput> =
                serde_json::from_value(
                    value
                        .get("stageExperience")
                        .cloned()
                        .unwrap_or_else(|| json!([])),
                )?;
            let materials: Vec<kbcs_bridge::materials::Input> = serde_json::from_value(
                value
                    .get("materialDrops")
                    .cloned()
                    .unwrap_or_else(|| json!([])),
            )?;
            ensure!(
                statistics.len() <= 4000
                    && enemy_statistics.len() <= 4000
                    && rewards.len() <= 64
                    && unit_damage.len() <= 64
                    && enemy_damage.len() <= 64
                    && metal_killer.len() <= 64
                    && poison.len() <= 64
                    && experience.len() <= 64
                    && stage_experience.len() <= 64
                    && materials.len() <= 64,
                "計算件数が上限を超えています"
            );
            let error = |code| anyhow::anyhow!("C++計算エラー{code}（1:入力範囲、2:整数上限）");
            let statistics = statistics
                .iter()
                .map(|input| kbcs_bridge::stat(input).map_err(error))
                .collect::<Result<Vec<_>>>()?;
            let enemy_statistics = enemy_statistics
                .iter()
                .map(|input| input.calculate().map_err(error))
                .collect::<Result<Vec<_>>>()?;
            let rewards = rewards
                .iter()
                .map(|input| kbcs_bridge::reward::legend_pick(input).map_err(error))
                .collect::<Result<Vec<_>>>()?;
            let unit_damage = unit_damage
                .iter()
                .map(|input| kbcs_bridge::unit_damage(input).map_err(error))
                .collect::<Result<Vec<_>>>()?;
            let enemy_damage = enemy_damage
                .iter()
                .map(|input| kbcs_bridge::enemy_damage(input).map_err(error))
                .collect::<Result<Vec<_>>>()?;
            let metal_killer = metal_killer
                .iter()
                .map(|input| kbcs_bridge::unit_metal_killer(input).map_err(error))
                .collect::<Result<Vec<_>>>()?;
            let poison = poison
                .iter()
                .map(|input| kbcs_bridge::enemy_poison(input).map_err(error))
                .collect::<Result<Vec<_>>>()?;
            let experience = experience
                .iter()
                .map(|input| kbcs_bridge::experience::legend(input).map_err(error))
                .collect::<Result<Vec<_>>>()?;
            let stage_experience = stage_experience
                .iter()
                .map(|input| kbcs_bridge::experience::stage(input).map_err(error))
                .collect::<Result<Vec<_>>>()?;
            let materials = materials
                .iter()
                .map(|input| kbcs_bridge::materials::plan(input).map_err(error))
                .collect::<Result<Vec<_>>>()?;
            return Ok(Reply::json(
                json!({"rewardPolicies":policies,"abi":kbcs_bridge::abi_version(),"ruleset":kbcs_bridge::ruleset_version(),
                "stats":statistics.iter().map(|output|output.stages[5]).collect::<Vec<_>>(),
                "legendRewards":rewards,"enemyStats":enemy_statistics,"unitDamage":unit_damage,"enemyDamage":enemy_damage,"metalKiller":metal_killer,"poison":poison,"legendExperience":experience,"stageExperience":stage_experience,"materialDrops":materials}),
            ));
        }

        if path == "/api/asset-hashes" {
            ensure!(
                method == "POST" && body.len() <= 16384,
                "原本照合の要求が不正です"
            );
            let paths: Vec<String> = serde_json::from_slice(body)?;
            ensure!(paths.len() <= 64, "原本照合の件数が多すぎます");
            let database =
                Database::open_path(&kbcs_data::store::current_path(&self.root, &self.region)?)?;
            let mut statement = database
                .connection
                .prepare("SELECT sha256 FROM asset_reference WHERE path=?")?;
            let hashes = paths
                .into_iter()
                .map(|path| {
                    let mut rows = statement.query([&path])?;
                    let hash: Option<String> = rows.next()?.map(|row| row.get(0)).transpose()?;
                    Ok((path, hash))
                })
                .collect::<Result<BTreeMap<_, _>>>()?;
            return Ok(Reply::json(json!(hashes)));
        }
        if path == "/api/stage-scene" {
            ensure!(
                method == "POST" && body.len() <= 16384,
                "ステージ描画の要求が不正です"
            );
            let input: crate::scene::Input = serde_json::from_slice(body)?;
            return self.scene_reply(&input, None);
        }

        if path == "/api/import" {
            ensure!(method == "POST", "POSTが必要です");
            let value: Value = serde_json::from_slice(body)?;
            let location = value["source"].as_str().unwrap_or(&self.source).to_owned();
            if location == kbcs_data::DEFAULT_SOURCE {
                ensure!(!self.busy.load(Ordering::SeqCst), "取り込み中です");
                self.updates.start("data")?;
                return Ok(Reply::json(json!({"accepted":true})));
            }
            ensure!(
                !self.updates.busy.load(Ordering::SeqCst),
                "ダウンロード中です"
            );
            ensure!(
                self.busy
                    .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
                    .is_ok(),
                "更新中です"
            );
            *self
                .progress
                .lock()
                .map_err(|_| anyhow::anyhow!("進捗ロック失敗"))? = Progress {
                verification: None,
                message: "取り込み中".into(),
                error: None,
            };
            let rebuild = value["rebuild"] == true;
            let service = self.clone();
            std::thread::spawn(move || {
                let progress = |message| {
                    if let Ok(mut progress) = service.progress.lock() {
                        progress.message = message;
                    }
                };
                let result = if rebuild {
                    import::rebuild(&location, &service.root, &service.region, progress)
                } else {
                    import::import(&location, &service.root, &service.region, progress)
                };
                if let Ok(mut progress) = service.progress.lock() {
                    match result {
                        Ok(report) => {
                            progress.message = format!(
                                "v{} / {}キャラ / {}形態",
                                report.version, report.units, report.forms
                            );
                            if let Ok(mut cache) = service.catalog.lock() {
                                cache.clear();
                            }
                        }
                        Err(error) => progress.error = Some(format!("{error:#}")),
                    }
                }
                service.busy.store(false, Ordering::SeqCst);
            });
            return Ok(Reply::json(json!({"accepted":true})));
        }
        if path == "/api/studio-motion" {
            ensure!(
                method == "POST" && !self.phone_surface && body.len() <= 1024,
                "素材の読込要求が不正です"
            );
            let input: kbcs_data::motions::studio::Request = serde_json::from_slice(body)?;
            // リクエスト間では既存の region/version/build_id/revision 照合で混在を防ぐ。
            let _snapshot = kbcs_data::releases::pin_snapshot(&self.root)?;
            let database = Database::open(&self.root, &self.region)?;
            let bytes = input.read(&database, &self.root, &self.region)?;
            return Ok(Reply {
                status: if bytes.is_some() { 200 } else { 404 },
                mime: if input.is_image() {
                    "image/png"
                } else {
                    "text/plain; charset=utf-8"
                },
                bytes: bytes.unwrap_or_default(),
            });
        }
        if path == "/api/motion-timeline" {
            ensure!(method == "POST", "POSTが必要です");
            let input: kbcs_bridge::motion::TimelineInput = serde_json::from_slice(body)?;
            let frames = kbcs_bridge::motion::timeline(input.soul_frames, input.special_frames)
                .map_err(|c| anyhow::anyhow!("モーション時計の入力不正: {c}"))?;
            return Ok(Reply::json(json!({"frames":frames})));
        }
        if path == "/api/motion-pose" {
            ensure!(
                method == "POST" && body.len() <= 16384,
                "描画入力が不正です"
            );
            let input: crate::motion_pose::Input = serde_json::from_slice(body)?;
            crate::motion_pose::validate_frames(&input)?;
            let current = kbcs_data::store::current_path(&self.root, &self.region)?;
            let key = format!("{}:{}", current.display(), input.key());
            let slot = cache_slot(&self.poses, key)?;
            let model = {
                let mut cached = slot
                    .lock()
                    .map_err(|_| anyhow::anyhow!("モデルのロック失敗"))?;
                if cached.is_none() {
                    let database = Database::open_path(&current)?;
                    *cached = Some(Arc::new(crate::motion_pose::model(
                        &database,
                        &self.region,
                        &input,
                    )?));
                }
                cached.as_ref().unwrap().clone()
            };
            if input.packed {
                return Ok(Reply {
                    status: 200,
                    mime: "application/x-kbcs-motion-poses",
                    bytes: crate::motion_pose::packed_frames(model, &input)?,
                });
            }
            return Ok(Reply::json(crate::motion_pose::frames(model, &input)?));
        }
        ensure!(method == "GET", "未対応の操作です");
        if path == "/api/reference-backgrounds" {
            let mut query = url.query_pairs();
            let (name, kind) = query.next().context("背景一覧の種別が必要です")?;
            ensure!(name == "kind" && query.next().is_none(), "背景一覧の条件が不正です");
            let database = Database::open(&self.root, &self.region)?;
            return Ok(Reply::json(kbcs_data::reference_backgrounds::catalog(
                &database, &self.root, &self.region, kind.as_ref(),
            )?));
        }
        if path == "/api/status" {
            let metadata = Database::open(&self.root, &self.region)
                .and_then(|db| db.metadata())
                .ok();
            let rebuild_source = metadata
                .as_ref()
                .and_then(|values| kbcs_data::source::snapshot_origin(&self.root, values).ok())
                .map(|(location, _)| location);
            let progress = self
                .progress
                .lock()
                .map_err(|_| anyhow::anyhow!("進捗ロック失敗"))?;
            return Ok(Reply::json(
                json!({"verification":progress.verification,"busy":self.busy.load(Ordering::SeqCst),"message":progress.message,"error":progress.error,"metadata":metadata,"rebuildSource":rebuild_source,"source":self.source,"updateSource":kbcs_data::DEFAULT_SOURCE,"dataDir":self.root,"assetDir":self.root.join("assets")}),
            ));
        }
        if let Some(id) = path.strip_prefix("/api/stage-audio/") {
            let id = id
                .strip_suffix(".mp3")
                .or_else(|| id.strip_suffix(".ogg"))
                .unwrap_or(id)
                .parse::<i64>()?;
            let slot = {
                let mut pending = self
                    .audio
                    .lock()
                    .map_err(|_| anyhow::anyhow!("音源一覧のロック失敗"))?;
                pending.retain(|_, slot| slot.strong_count() > 0);
                let slot = pending
                    .get(&id)
                    .and_then(Weak::upgrade)
                    .unwrap_or_else(|| Arc::new(Mutex::new(())));
                pending.insert(id, Arc::downgrade(&slot));
                slot
            };
            let _audio = slot
                .lock()
                .map_err(|_| anyhow::anyhow!("音源のロック失敗"))?;
            let database = Database::open(&self.root, &self.region)?;
            // Explicit camp-only source path: no fallback to external URLs or downloaded music cache.
            if url.query_pairs().any(|(key, value)| key == "source" && value == "installed") {
                ensure!(method == "GET", "音源操作が不正です");
                ensure!(url.query_pairs().count() == 3, "音源の版指定が不正です");
                let query = |name: &str| {
                    url.query_pairs().find(|(key, _)| key == name).map(|(_, value)| value.into_owned())
                };
                let build = query("localBuild").context("素材の版が指定されていません")?;
                let revision = query("localRevision").context("素材の版が指定されていません")?;
                let audio = kbcs_data::stage_media::installed_audio(&database, &self.root, id, &build, &revision)?;
                return Ok(Reply { status: 200, mime: audio.mime, bytes: audio.bytes });
            }
            let local_only = url
                .query_pairs()
                .any(|(key, value)| key == "source" && value == "local");
            let audio = if local_only {
                kbcs_data::stage_media::local_audio(&database, &self.root, id)?
            } else {
                kbcs_data::stage_media::audio(&database, &self.root, id)?
            };
            return Ok(Reply {
                status: 200,
                mime: audio.mime,
                bytes: audio.bytes,
            });
        }
        if path == "/api/motion" {
            let get = |key: &str| {
                url.query_pairs()
                    .find(|(k, _)| k == key)
                    .map(|(_, v)| v.into_owned())
            };
            let database = Database::open(&self.root, &self.region)?;
            if get("kind").as_deref() == Some("effect") {
                return Ok(Reply::json(kbcs_data::effects::manifest(
                    &database,
                    &get("id").unwrap_or_else(|| "skill_wave_attack".into()),
                )?));
            }
            let describe = if get("files").as_deref() == Some("0") {
                kbcs_data::motions::resources
            } else {
                kbcs_data::motions::manifest
            };
            return Ok(Reply::json(describe(
                &database,
                &self.region,
                &get("kind").unwrap_or_else(|| "unit".into()),
                get("id").unwrap_or_else(|| "0".into()).parse()?,
                get("form").unwrap_or_else(|| "0".into()).parse()?,
            )?));
        }
        if path == "/api/stage-variant" {
            let get = |key: &str| {
                url.query_pairs()
                    .find(|(k, _)| k == key)
                    .map(|(_, v)| v.into_owned())
                    .ok_or_else(|| anyhow::anyhow!("{key}が必要です"))
            };
            let database = Database::open(&self.root, &self.region)?;
            return Ok(Reply::json(kbcs_data::stages::variant(
                &database,
                &self.region,
                &get("map")?,
                get("stage")?.parse()?,
                &get("source")?,
            )?));
        }
        if [
            "/api/catalog",
            "/api/enemies",
            "/api/stages",
            "/api/stage-rewards",
            "/api/gacha",
            "/api/motion-effects",
            "/api/motion-choices",
            "/api/profile-icons",
        ]
        .contains(&path)
        {
            let motion_kind = url
                .query_pairs()
                .find(|(key, _)| key == "kind")
                .map(|(_, value)| value.into_owned())
                .unwrap_or_else(|| "unit".into());
            let category = if path == "/api/profile-icons" {
                "profile-icons"
            } else if path == "/api/motion-choices" {
                "motion-choices"
            } else if path == "/api/motion-effects" {
                "effects"
            } else if path == "/api/enemies" {
                "enemies"
            } else if path == "/api/stage-rewards" {
                "stage-rewards"
            } else if path == "/api/stages" {
                "stages"
            } else if path == "/api/gacha" {
                "gacha"
            } else {
                "units"
            };
            let map = url
                .query_pairs()
                .find(|(k, _)| k == "map")
                .map(|(_, v)| v.into_owned());
            let search = (category == "units" || category == "stages" && map.is_none())
                && url.query_pairs().any(|(key, value)| key == "view" && value == "search");
            let gzip = search && url.query_pairs().any(|(key, value)| key == "gzip" && value == "1");
            let mime = if gzip {
                "application/gzip"
            } else {
                "application/json; charset=utf-8"
            };
            let key = if search {
                format!("{category}-search/{gzip}")
            } else if category == "stages" {
                format!("stages/{}", map.as_deref().unwrap_or("index"))
            } else if category == "motion-choices" {
                format!("motion-choices/{motion_kind}")
            } else {
                category.to_owned()
            };
            let current = kbcs_data::store::current_path(&self.root, &self.region)?;
            let cached = self
                .catalog
                .lock()
                .map_err(|_| anyhow::anyhow!("表示キャッシュロック失敗"))?
                .get(&key)
                .filter(|(path, _)| path == &current)
                .map(|(_, bytes)| bytes.clone());
            if let Some(bytes) = cached {
                return Ok(Reply {
                    status: 200,
                    mime,
                    bytes,
                });
            }
            // 重い生成中は共有ロックを保持しない。別カタログの取得を妨げない。
            let database = Database::open_path(&current)?;
            let mut value = if category == "profile-icons" {
                kbcs_data::view::profile_icons(&database, &self.region)?
            } else if category == "motion-choices" {
                kbcs_data::motions::choices(&database, &self.region, &motion_kind)?
            } else if category == "effects" {
                kbcs_data::effects::catalog(&database)?
            } else if category == "enemies" {
                kbcs_data::enemies::catalog(&database, &self.region)?
            } else if category == "gacha" {
                kbcs_data::gacha::catalog(&database, &self.root)?
            } else if category == "stage-rewards" {
                kbcs_data::stages::reward_index(&database, &self.region)?
            } else if category == "stages" {
                if let Some(map) = map.as_deref() {
                    kbcs_data::stages::catalog_map(&database, &self.region, Some(map))?
                } else if search {
                    kbcs_data::stages::search_index(&database, &self.region)?
                } else {
                    kbcs_data::stages::search_catalog(&database, &self.region)?
                }
            } else if search {
                kbcs_data::view::search_index(&database, &self.region)?
            } else {
                kbcs_data::view::catalog(&database, &self.region)?
            };
            if matches!(category, "units" | "enemies") {
                pin_property_atlas(&mut value);
                crate::detail_interference::populate_catalog(&mut value);
            }
            let bytes = serde_json::to_vec(&value)?;
            let bytes = if gzip {
                let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::fast());
                encoder.write_all(&bytes)?;
                encoder.finish()?
            } else {
                bytes
            };
            self.catalog
                .lock()
                .map_err(|_| anyhow::anyhow!("表示キャッシュロック失敗"))?
                .insert(key, (current, bytes.clone()), bytes.len());
            return Ok(Reply {
                status: 200,
                mime,
                bytes,
            });
        }
        if let Some(logical) = path.strip_prefix("/api/asset/") {
            kbcs_data::source::safe_path(logical)?;
            let database = Database::open(&self.root, &self.region)?;
            let query = |key: &str| url.query_pairs().find(|(k, _)| k == key).map(|(_, v)| v);
            let bytes = if let Some(build) = query("localBuild") {
                let revision = query("localRevision").context("素材の版が指定されていません")?;
                kbcs_data::source::local_asset_at(
                    &database, &self.root, logical, &build, &revision,
                )?
            } else {
                kbcs_data::source::asset(&database, &self.root, logical)?
            };
            return Ok(Reply {
                status: 200,
                mime: if logical.ends_with(".png") {
                    "image/png"
                } else {
                    "text/plain; charset=utf-8"
                },
                bytes,
            });
        }
        if path == "/api/source" {
            let id = url
                .query_pairs()
                .find(|(key, _)| key == "id")
                .map(|(_, value)| value.parse::<u32>())
                .transpose()?
                .unwrap_or(0);
            let database = Database::open(&self.root, &self.region)?;
            let enemy = url.query_pairs().any(|(key, value)| key == "kind" && value == "enemy");
            let logical = if enemy { "Data/t_unit.csv".into() } else { format!("Data/unit{:03}.csv", id + 1) };
            let (original, kind, sha, bytes) = database.source(&logical)?;
            let text = if enemy {
                kbcs_data::enemies::raw_cells(&database, &self.region, id)?.join(",")
            } else {
                String::from_utf8_lossy(&bytes).into_owned()
            };
            return Ok(Reply::json(
                json!({"metadata":database.metadata()?,"logical":logical,"original":original,"sourceKind":kind,"sha256":sha,"text":text}),
            ));
        }
        let name = if path.ends_with('/') {
            format!("{}index.html", path.trim_start_matches('/'))
        } else {
            path.trim_start_matches('/').to_owned()
        };
        if let Some(file) = UI.get_file(&name) {
            let mime = match name.rsplit('.').next().unwrap_or_default() {
                "html" => "text/html; charset=utf-8",
                "js" => "text/javascript; charset=utf-8",
                "css" => "text/css; charset=utf-8",
                "png" => "image/png",
                "woff2" => "font/woff2",
                "json" => "application/json; charset=utf-8",
                _ => "application/octet-stream",
            };
            return Ok(Reply {
                status: 200,
                mime,
                bytes: if mime.starts_with("text/html") && !self.phone_surface {
                    // 初回の起動画面とページ遷移を、本文を描画する前に設定する。
                    String::from_utf8_lossy(file.contents())
                        .replacen(
                            "<head>",
                            &format!(
                                concat!(
                                    r#"<head><script src="/startup-boot.js" data-kbcs-launch="{}"></script>"#,
                                    r#"<script src="/page-transition.js"></script>"#,
                                ),
                                self.launch_id,
                            ),
                            1,
                        )
                        .replacen(
                            r#"<script type="module" src="/src/app/main.js">"#,
                            r#"<script type="module" src="/src/app/main.js" blocking="render">"#,
                            1,
                        )
                        .into_bytes()
                } else {
                    file.contents().to_vec()
                },
            });
        }
        Ok(Reply{status:404,mime:"text/html; charset=utf-8",bytes:"<!doctype html><meta charset=utf-8><link rel=stylesheet href=/src/shared/ui/site.css><main class=page-main><h1>未実装</h1><a href=/>ホームへ</a></main>".as_bytes().to_vec()})
    }
}

pub fn serve(root: PathBuf, region: String, source: String, bind: &str) -> Result<()> {
    let address: std::net::SocketAddr = bind.parse()?;
    ensure!(
        address.ip().is_loopback(),
        "プレビューはループバックアドレスに限定します"
    );
    let server = tiny_http::Server::http(address).map_err(|error| anyhow::anyhow!("{error}"))?;
    let service = Service::new(root, region, source);
    service.grant_launch_cat_food();
    service.start_updates();
    println!("{} preview: http://{bind}/", crate::DISPLAY_NAME);
    for mut request in server.incoming_requests() {
        let service = service.clone();
        let path = request.url().to_owned();
        dispatch(&service, &path, move |service, accepted| {
            if !accepted {
                let _ =
                    request.respond(tiny_http::Response::from_string("Busy").with_status_code(503));
                return;
            }
            let mut body = Vec::new();
            if let Err(error) = request.as_reader().take(1024 * 1024).read_to_end(&mut body) {
                eprintln!("{error}");
                return;
            }
            let origin = request
                .headers()
                .iter()
                .find(|header| header.field.equiv("Origin"))
                .map(|header| header.value.as_str());
            let reply = if request.method().as_str() == "POST"
                && origin.is_some_and(|value| value != format!("http://{address}"))
            {
                Reply {
                    status: 403,
                    mime: "text/plain",
                    bytes: b"Forbidden origin".to_vec(),
                }
            } else {
                service.handle(request.method().as_str(), request.url(), &body)
            };
            let response = tiny_http::Response::from_data(reply.bytes)
                .with_status_code(reply.status)
                .with_header(tiny_http::Header::from_bytes("Content-Type", reply.mime).unwrap())
                .with_header(
                    tiny_http::Header::from_bytes("X-Content-Type-Options", "nosniff").unwrap(),
                );
            let _ = request.respond(response);
        });
    }
    Ok(())
}

use std::io::Read;

#[test]
fn native_calculation_service_contract() {
    let options_root =
        std::env::temp_dir().join(format!("kbcs-battle-options-{}", std::process::id()));
    let options_service = Service::new(options_root.clone(), "jp".into(), String::new());
    assert_eq!(
        options_service
            .handle("GET", "/api/battle-options", b"")
            .status,
        200
    );
    let options = br#"{"bgmLevel":0,"seLevel":1,"rows":1}"#;
    assert_eq!(
        options_service
            .handle("PUT", "/api/battle-options", options)
            .status,
        200
    );
    let reopened = Service::new(options_root.clone(), "jp".into(), String::new());
    let saved = reopened.handle("GET", "/api/battle-options", b"");
    assert_eq!(
        serde_json::from_slice::<Value>(&saved.bytes).unwrap(),
        serde_json::from_slice::<Value>(options).unwrap()
    );
    assert_eq!(
        reopened
            .handle(
                "PUT",
                "/api/battle-options",
                br#"{"bgmLevel":4,"seLevel":1,"rows":1}"#
            )
            .status,
        400
    );
    assert_eq!(
        reopened
            .handle(
                "PUT",
                "/api/battle-options",
                br#"{"bgmLevel":0,"seLevel":1,"rows":1,"unknown":1}"#
            )
            .status,
        400
    );
    // 自分で作った試験用SQLiteだけを閉じて削除する。
    drop(reopened);
    drop(options_service);
    std::fs::remove_file(options_root.join("user/battle-options.sqlite")).unwrap();
    std::fs::remove_dir(options_root.join("user")).unwrap();
    std::fs::remove_dir(options_root).unwrap();
    let service = Service::new(PathBuf::new(), "jp".into(), String::new());
    let home = service.handle("GET", "/", b"");
    let html = String::from_utf8(home.bytes).unwrap();
    assert!(html.find("/startup-boot.js").unwrap() < html.find("type=\"module\"").unwrap());
    assert!(html.find("/startup-boot.js").unwrap() < html.find("<body").unwrap());
    // 画面ごとに初回判定が変わらず、実際の起動演出も同梱されている。
    let launch = format!(r#"data-kbcs-launch="{}""#, service.launch_id);
    assert!(html.contains(&launch));
    let settings = service.clone().handle("GET", "/pages/settings/", b"");
    assert!(String::from_utf8(settings.bytes).unwrap().contains(&launch));
    for asset in [
        "/startup-boot.js",
        "/startup.js",
        "/startup-wordmark.js",
        "/startup-wordmark-data.js",
        "/startup.css",
        "/startup-wordmark.css",
    ] {
        let response = service.handle("GET", asset, b"");
        assert_eq!(response.status, 200, "{asset}");
        assert!(!response.bytes.is_empty());
    }
    let workspace_script = r#"<script type="module" src="/src/app/main.js" blocking="render">"#;
    assert!(html.find("/page-transition.js").unwrap() < html.find(workspace_script).unwrap());
    let popup: Vec<Value> = (0..5).map(|frame| json!({"viewport":1422,"count":1,"widths":[200,0,0,0,0,0,0,0],"scaleFrame":frame,"cut":[0,0,100,100],"padding":[6,6]})).collect();
    let single = service.handle(
        "POST",
        "/api/battle-popup",
        &serde_json::to_vec(&popup).unwrap(),
    );
    assert_eq!(single.status, 200);
    let expected: Value = serde_json::from_slice(&single.bytes).unwrap();
    let batch = service.handle(
        "POST",
        "/api/battle-popup",
        &serde_json::to_vec(&(0..50).map(|i| popup[i % 5].clone()).collect::<Vec<_>>()).unwrap(),
    );
    assert_eq!(batch.status, 200);
    let layouts: Vec<Value> = serde_json::from_slice(&batch.bytes).unwrap();
    assert_eq!(layouts.len(), 50);
    for group in layouts.chunks(5) {
        assert_eq!(group, expected.as_array().unwrap());
    }
    assert_eq!(
        service
            .handle(
                "POST",
                "/api/battle-popup",
                &serde_json::to_vec(&vec![popup[0].clone(); 65]).unwrap()
            )
            .status,
        400
    );
    let shield =
        json!({"shieldBase":1_666_666,"rowPercent":120,"crownPercent":150,"chapterRate":-1});
    let hp = json!({"base":1_666_666,"rowPercent":120,"crownPercent":150,"crystalMax":600,"crystalTreasure":500,"castleAttack":0});
    let calculate = |rows: Value| {
        service.handle(
            "POST",
            "/api/calculate",
            &serde_json::to_vec(&json!({"enemyStats":rows})).unwrap(),
        )
    };
    let reply = calculate(json!([shield, hp]));
    assert_eq!(reply.status, 200);
    let values: Value = serde_json::from_slice(&reply.bytes).unwrap();
    assert_eq!(
        values["enemyStats"][0]["stages"],
        json!([1_999_999, 2_999_998, 2_999_998])
    );
    assert_eq!(
        values["enemyStats"][1]["stages"],
        json!([1_999_999, 2_999_998, 5_999_996])
    );
    let mut invalid = shield.clone();
    invalid["crystalMax"] = json!(600);
    assert_eq!(calculate(json!([invalid])).status, 400);
    let mut invalid = shield;
    invalid["rowPercent"] = json!(-1);
    assert_eq!(calculate(json!([invalid])).status, 400);
    for (key, fixture) in [
        (
            "enemyStats",
            include_str!("../../../native/kbcs-core/tests/enemy-stat-vectors.json"),
        ),
        (
            "legendRewards",
            include_str!("../../../native/kbcs-core/tests/reward-vectors.json"),
        ),
        (
            "stageExperience",
            include_str!("../../../native/kbcs-core/tests/band-experience-vectors.json"),
        ),
    ] {
        let fixture: Value = serde_json::from_str(fixture).unwrap();
        let rows = &fixture["vectors"].as_array().unwrap()
            [..fixture["vectors"].as_array().unwrap().len().min(64)];
        let body = serde_json::to_vec(
            &json!({key:rows.iter().map(|row| &row["input"]).collect::<Vec<_>>()}),
        )
        .unwrap();
        let reply = service.handle("POST", "/api/calculate", &body);
        assert_eq!(reply.status, 200);
        let result: Value = serde_json::from_slice(&reply.bytes).unwrap();
        assert_eq!(result["abi"], 5);
        assert_eq!(result["ruleset"], 1507021);
        assert_eq!(result[key].as_array().unwrap().len(), rows.len());
        for (row, output) in rows.iter().zip(result[key].as_array().unwrap()) {
            if key == "enemyStats" || key == "stageExperience" {
                assert_eq!(output["stages"], row["stages"]);
            } else {
                for field in ["winner", "consumed", "markAcquired", "radarBlocked"] {
                    assert_eq!(output[field], row[field]);
                }
            }
        }
    }
    let reply = service.handle(
        "POST",
        "/api/motion-timeline",
        br#"{"soulFrames":49,"specialFrames":81}"#,
    );
    assert_eq!(reply.status, 200);
    let result: Value = serde_json::from_slice(&reply.bytes).unwrap();
    assert_eq!(result["frames"].as_array().unwrap().len(), 106);
    assert_eq!(result["frames"][24]["phase"], 1);
    assert_eq!(result["frames"][105]["phase"], 2);
    for body in [
        br#"{"soulFrames":-1,"specialFrames":0}"#.as_slice(),
        br#"{"soulFrames":1,"specialFrames":1,"unknown":1}"#,
    ] {
        assert_eq!(
            service.handle("POST", "/api/motion-timeline", body).status,
            400
        );
    }
    let reply = service.handle(
        "POST",
        "/api/motion-pose",
        br#"{"kind":"unit","id":0,"resource":"body","clip":"02","frames":[],"facing":1}"#,
    );
    assert_eq!(reply.status, 400);
    assert!(
        serde_json::from_slice::<Value>(&reply.bytes).unwrap()["error"]
            .as_str()
            .unwrap()
            .contains("表示フレーム")
    );
    // ルートとPODの両方で未知項目を拒否し、DBを開かず検査できる。
    for body in [br#"{"unknown":[]}"#.as_slice(), br#"{"enemyStats":[{"base":0,"rowPercent":100,"crownPercent":100,"crystalMax":0,"crystalTreasure":0,"castleAttack":0,"unknown":1}]}"#] {
        assert_eq!(service.handle("POST", "/api/calculate", body).status, 400);
    }
}

#[cfg(test)]
mod deployment_tests {
    use super::*;
    use kbcs_bridge::battle_screen::{Config, State};

    fn snapshot(orders: Value) -> Value {
        let mut slots = vec![Value::Null; 10];
        slots[0] = json!({"unitId":0});
        slots[9] = json!({"unitId":1});
        json!({"formation":{"slots":slots},"battleOrders":orders})
    }

    #[test]
    fn orders_keep_same_frame_sequence_and_distinguish_empty_from_missing() {
        assert!(battle_orders(&json!({}), false).unwrap().is_none());
        assert!(battle_orders(&json!({}), true).unwrap().is_none());
        assert!(
            battle_orders(&snapshot(json!([])), false)
                .unwrap()
                .unwrap()
                .is_empty()
        );
        assert!(battle_orders(&snapshot(json!([])), true).is_err());
        let value = snapshot(json!([
            {"slot":9,"frame":0},{"slot":0,"frame":0},{"slot":0,"frame":1000000}
        ]));
        let orders = battle_orders(&value, false).unwrap().unwrap();
        assert_eq!(
            orders
                .iter()
                .map(|o| match o {
                    kbcs_bridge::battle::PlanOrder::Deploy(o) => (o.frame, o.slot),
                    _ => panic!("v1に予約操作あり"),
                })
                .collect::<Vec<_>>(),
            [(0, 9), (0, 0), (1_000_000, 0)]
        );
        let max = snapshot(json!(vec![json!({"slot":0,"frame":0}); 4096]));
        assert_eq!(battle_orders(&max, false).unwrap().unwrap().len(), 4096);
    }

    #[test]
    fn orders_reject_malformed_data_invalid_frames_and_absent_slots() {
        for input in [
            Value::Null,
            json!({}),
            json!([[0, 0]]),
            json!([{"frame":0,"slot":0,"extra":0}]),
            json!([{"frame":-1,"slot":0}]),
            json!([{"frame":1000001,"slot":9}]),
            json!([{"frame":0.5,"slot":0}]),
            json!([{"frame":0,"slot":"9"}]),
            json!([{"frame":1,"slot":0},{"frame":0,"slot":9}]),
            json!([{"frame":0,"slot":-1}]),
            json!([{"frame":0,"slot":10}]),
            json!([{"frame":0,"slot":1}]),
            json!(vec![json!({"slot":0,"frame":0}); 4097]),
        ] {
            assert!(battle_orders(&snapshot(input), false).is_err());
        }
        let no_team = json!({"battleOrders":[{"slot":0,"frame":0}]});
        assert!(battle_orders(&no_team, false).is_err());
    }

    #[test]
    fn plan_v2_requires_explicit_controls_and_checked_items() {
        use kbcs_bridge::battle::{PlanAction, PlanOrder};
        let mut value = snapshot(json!([
            {"frame":0,"action":"cannon"},{"frame":0,"slot":0},{"frame":1,"action":"sniper"}
        ]));
        assert!(battle_orders(&value, false).is_err());
        value["battleOrdersVersion"] = json!(2);
        assert!(battle_orders(&value, false).is_err());
        value["items"] = json!({"sniper":true});
        assert!(battle_orders(&value, true).is_err());
        let orders = battle_orders(&value, false).unwrap().unwrap();
        assert!(matches!(
            orders.as_slice(),
            [
                PlanOrder::Control {
                    frame: 0,
                    action: PlanAction::Cannon
                },
                PlanOrder::Deploy(_),
                PlanOrder::Control {
                    frame: 1,
                    action: PlanAction::Sniper
                }
            ]
        ));
        for version in [json!(1), json!(3), json!("2"), Value::Null] {
            value["battleOrdersVersion"] = version;
            assert!(battle_orders(&value, false).is_err());
        }
        assert!(battle_orders(&json!({"battleOrdersVersion":2}), false).is_err());
        value["battleOrdersVersion"] = json!(2);
        for entry in [
            json!({"frame":-1,"action":"cannon"}),
            json!({"frame":1000001,"action":"cannon"}),
            json!({"frame":0,"action":"cannon","slot":0}),
            json!({"frame":0,"action":"sniper","on":false}),
            json!({"frame":0,"action":"other"}),
            json!({"frame":0,"action":7}),
            json!({"frame":0,"action":null}),
            json!({"frame":0,"action":{"cannon":null}}),
            json!({"frame":0,"slot":1}),
            json!([0, 0]),
        ] {
            value["battleOrders"] = json!([entry]);
            assert!(battle_orders(&value, false).is_err(), "{value}");
        }
        value["battleOrders"] = json!([{"frame":1,"action":"cannon"},{"frame":0,"slot":0}]);
        assert!(battle_orders(&value, false).is_err());
    }

    #[test]
    fn event_schedule_rejects_invalid_query_and_phone_refresh() {
        let root = std::env::temp_dir().join("kbcs-event-route-unsupported-region");
        let service = Service::new(root, "jp".to_owned(), kbcs_data::DEFAULT_SOURCE.to_owned());
        let invalid = [
            "/api/events/schedule?region=jp&region=kr",
            "/api/events/schedule?url=https%3A%2F%2Fexample.invalid",
            "/api/events/schedule?region=unknown",
        ];
        for path in invalid {
            assert_eq!(service.handle("GET", path, &[]).status, 400);
        }
        assert_eq!(service.handle("GET", "/api/events/schedule/refresh", &[]).status, 400);
        let phone = service.phone_service();
        assert_eq!(phone.handle("POST", "/api/events/schedule/refresh?region=jp", &[]).status, 400);
        let reply = phone.handle("GET", "/api/events/schedule?region=kr", &[]);
        assert_eq!(reply.status, 200);
        let state: Value = serde_json::from_slice(&reply.bytes).unwrap();
        assert_eq!(state["region"], "kr");
        assert_eq!(state["status"], "unavailable");
        assert_eq!(state["reason"], "region_not_supported");
    }

    #[test]
    fn plan_routes_reject_phone_and_unknown_sessions_before_start() {
        let service = Service::new(
            PathBuf::from("unused-plan-test"),
            "jp".into(),
            String::new(),
        );
        let phone = service.phone_service();
        let plan = "/api/battle-session/plan?session=test";
        for (target, method, path, expected) in [
            (&phone, "GET", plan, "PC"),
            (&service, "POST", plan, "GET"),
            (&service, "GET", "/api/battle-session/plan", "戦闘ID"),
            (
                &service,
                "GET",
                "/api/battle-session/plan?session=",
                "戦闘ID",
            ),
            (
                &service,
                "GET",
                "/api/battle-session/plan?session=x&session=y",
                "戦闘ID",
            ),
            (&service, "GET", plan, "終了"),
        ] {
            let reply = target.handle(method, path, &[]);
            assert_eq!(reply.status, 400);
            assert!(String::from_utf8_lossy(&reply.bytes).contains(expected));
        }
        let start = |orders| {
            serde_json::to_vec(&json!({
                "snapshot":snapshot(orders), "config":Config::default(), "state":State::default(),
                "scene":{"session":"test","background":0,"width":4800,"castleSet":0}
            }))
            .unwrap()
        };
        for (target, value, expected) in [
            (&phone, json!([]), "PC"),
            (&service, json!([{"frame":0,"slot":1}]), "編成枠"),
        ] {
            let reply = target.handle("POST", "/api/battle-session?local=1", &start(value));
            assert_eq!(reply.status, 400);
            let message = String::from_utf8_lossy(&reply.bytes);
            assert!(message.contains(expected), "{message}");
            assert!(target.battles.lock().unwrap().is_empty());
        }
    }
}
