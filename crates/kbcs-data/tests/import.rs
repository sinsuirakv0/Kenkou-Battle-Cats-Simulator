use anyhow::{Context, Result};
use kbcs_data::{
    import,
    model::{animation_length, numeric_rows},
    source::{hash, safe_path},
    store::Database,
};
use serde_json::{Value, json};
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
    time::{SystemTime, UNIX_EPOCH},
};

struct Fixture(PathBuf);
impl Drop for Fixture {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn write(root: &Path, name: &str, bytes: &[u8]) -> Result<()> {
    let path = root.join(name);
    fs::create_dir_all(path.parent().unwrap())?;
    fs::write(path, bytes)?;
    Ok(())
}

fn git(root: &Path, arguments: &[&str]) {
    assert!(
        Command::new("git")
            .arg("-C")
            .arg(root)
            .args(arguments)
            .output()
            .unwrap()
            .status
            .success()
    );
}

fn commit(root: &Path) {
    git(root, &["add", "."]);
    git(
        root,
        &[
            "-c",
            "user.name=KBCS fixture",
            "-c",
            "user.email=fixture@example.invalid",
            "-c",
            "commit.gpgsign=false",
            "commit",
            "-qm",
            "fixture",
        ],
    );
}

fn source(root: &Path, region: &str) -> Result<()> {
    source_layout(root, region, None, "fixture")
}

fn source_layout(root: &Path, region: &str, storage: Option<u32>, local: &str) -> Result<()> {
    fixture_layout(root, region, storage, local, false)
}

fn fixture_layout(
    root: &Path,
    region: &str,
    storage: Option<u32>,
    local: &str,
    with_book: bool,
) -> Result<()> {
    let header = json!({"schemaVersion":1,"datasetId":"fixture","buildId":"fixture-build","sourceRegion":region,"versionCode":1,"versionName":"fixture"});
    let mut settings = vec!["0"; 63];
    for (column, value) in [
        (20, "30"),
        (21, "10"),
        (23, "1000"),
        (25, "20"),
        (27, "12345"),
        (28, "1"),
        (29, "2"),
        (30, "2"),
        (31, "1"),
    ] {
        settings[column] = value;
    }
    settings[61] = "-1";
    settings[62] = "-1";
    let mut enemy = vec!["0"; 113];
    for (column, value) in [
        (0, "90"),
        (1, "3"),
        (2, "8"),
        (3, "8"),
        (4, "17"),
        (5, "140"),
        (6, "15"),
        (12, "8"),
        (37, "1"),
        (50, "-1"),
        (59, "1"),
    ] {
        enemy[column] = value;
    }
    if with_book {
        enemy[50] = "1";
        enemy[52] = "2";
        enemy.extend(["0", "-1", "0", "0", "57", "0"]);
    }
    let mut other_enemy = vec!["0"; 113];
    if with_book {
        other_enemy[49] = "1";
        other_enemy[110] = "1";
    }
    let reserved = vec!["0"; 113].join(",");
    let mut unit_row = "100,3,10,8,15,140,50,75,0,320,0,0,0,8"
        .split(',')
        .collect::<Vec<_>>();
    unit_row.resize(119, "");
    unit_row[118] = "50";
    let data = [
        ("Data/bg.csv","id,r,g,b,r,g,b,r,g,b,r,g,b,cut,top\n1001,0,0,0,0,0,0,0,0,0,0,0,0,0,0".into()),
        ("Data/bg1001.json",String::new()),
        ("ImageData/bg00.imgcut","[imgcut]\n0\nunused.png\n1\n0,0,1,1".into()),
        ("Data/t_unit.csv",[reserved.clone(),reserved,enemy.join(","),other_enemy.join(",")].join("\n")),
        ("res/Enemyname.tsv","わんこ".into()),
        ("res/EnemyPictureBook_ja.csv","名前,説明<br>検証".into()),
        ("ImageData/000_e02.maanim","[modelanim:animation]\n1\n1\n0,0\n2\n-1,0\n46,0".into()),
        ("ImageData/000_f.imgcut", "[imgcut]\n0\nC:\\artist\\000_f.png\n1\n0,0,1,1".into()),
        ("ImageData/000_f.mamodel", "[modelanim:model]\n3\n1\n-1,0,0,0,0,0,0,0,100,100,0,255,0\n100,360,255\n0".into()),
        ("ImageData/000_f00.maanim", "[modelanim:animation]\n1\n1\n0,2,1,0,0\n1\n0,0,0,0".into()),
        ("ImageData/000_f_entry.maanim", "[modelanim:animation]\n1\n0".into()),
        ("ImageData/000_foreign.maanim", "[modelanim:animation]\n1\n1\n1,2,1,0,0\n1\n0,0,0,0".into()),
        ("Data/unitbuy.csv", settings.join(",")),
        ("Data/unitlevel.csv", vec!["100"; 20].join(",")),
        (
            "Data/unit001.csv",
            ["100,3,10,8,15,140,50,75,0,320,0,0,0,8".to_owned(),"100,3,10,8,15,140,50,75,0,320,0,0,0,8".to_owned(),unit_row.join(",")].join("\n"),
        ),
        (
            "Data/SkillAcquisition.csv",
            "ID,typeID,skills\n0,1,27,3,10,5,0,0,0,0,0,0,1,1,-1,0,70,1,0,20,0,0,0,0,0,0,2,1,1,1"
                .into(),
        ),
        ("Data/SkillLevel.csv", "id,levels\n1,5,10,15".into()),
        (
            "res/SkillDescriptions.csv",
            "id,text\n1,速度<br>検証\n2,攻撃力".into(),
        ),
        ("res/nyankoPictureBook_ja.csv","\"日本編,第1章\",条件<br>確認,@,Lv10で進化,@,@,合計Lv30到達後,必要XPと素材,@".into()),
        ("res/GatyaitemName.csv","アイテム0\n別のアイテム\n種2\n素材3\n実1".into()),
        ("res/Map_Name.csv","0,検証レジェンド\n24000,検証マップ\n39000,検証PR".into()),
        ("res/StageName_RN_ja.csv","出現行の検証".into()),
        ("Data/Map_option.csv","ID,冠数\n0,4,0,100,150,200,300,0,0,0,0,0,0,0,0,0,0,0,0,末尾の説明".into()),
        ("Data/Stage_option.csv","0,3,-1,6,0,0,0,0,0".into()),
        ("Data/difficulty_level.tsv","0\t1.2".into()),
        ("Data/DropItem.csv","0,0.75,1,1,1,3,3,3,3,3,3,3,3,60,13,0,13,13".into()),
        ("Data/Gatyaitembuy.csv","Rarity,reflectORstorage,Price,stageDropItemID,quantity,SeverID,category,index,srcItemID,mainMenuType,gatyaTicketID,imgID\n0,0,1,0,1,0,7,0\n0,0,1,91,1,0,7,1\n0,0,1,2,1,0,7,2\n0,0,1,3,1,0,7,3\n0,0,1,1,1,0,3,1,-1,0,-1,8".into()),
        ("Data/MapStageDataN_000.csv","1,0\n0\n50,3040,31,90,4,30,1,2,-1,-1".into()),
        ("Data/stageRN000_00.csv","6,0,0,0,0,0\n5800,500000,1,1,10,8,0,0,0,0\n2,0,-7,3,9,300,0,9,2,0,0,-17,1,3,\n2,1,0,1,1,100,0,9,0,100\n0,\n2,999".into()),
        ("res/StageName_RA_ja.csv","第1ステージ,第2ステージ,時刻報酬".into()),
        ("res/StageName_RPR_ja.csv","PR入手先".into()),
        ("Data/MapStageDataPR_000.csv","1,0\n0\n0,0,0,0,0,100,1000,1,-1,-1".into()),
        ("Data/MapStageDataA_000.csv","1,0\n0\n0,0,0,0,0,100,1000,1,0,50,1000,1,0\n0,0,0,0,0,100,1000,1,0\n0,0,0,0,0,100,1000,1,-2,-2,-2,-2,-2,-2,-2,0\n 1：末尾の説明".into()),
        ("Data/MapStageDataS_000.csv","1,2,0,0,0\n0\n50,12345,31,100,31,100,1,2,-2,-2,-2,-2,-2,-2,-2,1,8500,3,5,-1".into()),
        ("res/StageName_RS_ja.csv","スコアの検証".into()),
        ("Data/stageRS000_00.csv","0,0,0,0,0,0\n4000,1000,1,1,0,20,0,0,0,0\n2,0,1,300,150,100,0,9,0,100,.,0,0,0".into()),
        ("Data/MapStageDataL_000.csv","36,-1,-1,0,0\n0\n20,240,0,100,0,100,1,1,-1".into()),
        ("Data/stageL000_100.csv","0,0,0,0,0,0\n4500,2000,1,1,0,20,0,0,0,0\n2,0,1,2,3,100,0,9,0,100".into()),
        ("Data/stage_conditions.csv","33000,0,0,100,100".into()),
        ("Data/MapStageDataD_000.csv","22,-1,-1,0,0\n0\n50,900,0,100,0,100,1,1,-3,1,2,1,-1".into()),
        ("Data/PlayDungeonD_000.csv","100001,-1,0,0,1,2,3,4,1".into()),
        ("Data/MapStageDataClearCountReward.json",r#"{"MapID":{"1000":{"0":{"data":[{"DropItemID":-1,"Quantity":0},{"DropItemID":2,"Quantity":3}]}}}}"#.into()),
        ("Data/stageNormal1_0.csv","-1,-1,-1\n-1\n30,0,31,100,31,0,1,1,-2,-2,-2,-2,-2,-2,-2,1,8500,3,10,-1\n-1,".into()),
        ("Data/stageW04_00.csv","4000,1000,1,1,0,20,0,0,0,0\n2,0,1,2,3,100,0,9,0,100".into()),
        ("Data/fixed_formation.csv","MapID,Level,StageNo,PresetFileName\n1000,0,0,Example.preset".into()),
        ("Data/Example.preset",r#"{"chara":{"data":{"0":{"evolution":"1","level":"5","plus":"2"}}},"slot":{"data":{"0":{"cannon":"0","chara":["0"]}}}}"#.into()),
        ("Data/drop_chara.csv","reward,save,id\n1000,1,0".into()),
        ("Data/NyancomboData.csv","0,0,0,0,1,-1,-1,-1,-1,-1,-1,-1,-1,0,0\n0,-1,0,0,1,-1,-1,-1,-1,-1,-1,-1,-1,0,0".into()),
        ("res/Nyancombo_ja.csv","検証コンボ\n無効なコンボ".into()),
        ("res/Nyancombo1_ja.csv","攻撃力アップ".into()),
        ("res/Nyancombo2_ja.csv","【小】".into()),
        ("Data/NyancomboParam.tsv","10\t15\t20".into()),
        ("Data/Charagroup.csv","0,combo_fixture_group,3,0".into()),
        ("res/localizable.tsv","combo_fixture_group\tFixture group".into()),
    ];
    let data = data.into_iter().chain([
        (
            "ImageData/skill_shield.mamodel",
            "[mamodel]\n0\n1\n-1,9,0,0,0,0,0,0,100,100,0,255,0".into(),
        ),
        (
            "ImageData/skill_shield_e.mamodel",
            "[mamodel]\n0\n1\n-1,10,0,0,0,0,0,0,100,100,0,255,0".into(),
        ),
        (
            "ImageData/skill009.imgcut",
            "[imgcut]\n0\nskill999.png\n1\n0,0,1,1".into(),
        ),
        (
            "ImageData/skill010.imgcut",
            "[imgcut]\n0\nskill999.png\n1\n0,0,1,1".into(),
        ),
        (
            "ImageData/skill_shield.maanim",
            "[modelanim:animation]\n0\n0".into(),
        ),
        (
            "ImageData/skill_shield_e.maanim",
            "[modelanim:animation]\n0\n0".into(),
        ),
        (
            "ImageData/bg_fixture.mamodel",
            "[mamodel]\n0\n1\n-1,0,0,0,0,0,0,0,100,100,0,255,0".into(),
        ),
        (
            "ImageData/bg_fixture.imgcut",
            "[imgcut]\n0\nbg_alias.png\n1\n0,0,1,1".into(),
        ),
    ]);
    let mut files = serde_json::Map::new();
    for (logical, content) in data {
        let path = format!("{region}/Local/{local}/{logical}");
        write(root, &path, content.as_bytes())?;
        files.insert(logical.into(),json!({"path":path,"size":content.len(),"sha256":hash(content.as_bytes()),"sourceKind":"local"}));
    }
    for logical in [
        "Number/000_f.png",
        "Image/skill009.png",
        "Image/skill010.png",
        "Image/skill999.png",
        "Image/bg_alias.png",
        "Image/gatyaitemD_08_f.png",
    ] {
        let path = format!("{region}/Local/{local}/{logical}");
        let bytes = include_bytes!("fixtures/pixel.png");
        write(root, &path, bytes)?;
        files.insert(
            logical.into(),
            json!({"path":path,"size":bytes.len(),"sha256":hash(bytes),"sourceKind":"local"}),
        );
    }
    if with_book {
        let axis: String = (0..16).map(|i| format!("{i},0,0,-1,-1\n")).collect();
        let title = |name: &str| format!("{}【{name}】,説明", "＠\n".repeat(16 + 90));
        for (logical, bytes) in [
            (
                "Data/nyankoPictureBookData_Attribute.csv",
                axis.into_bytes(),
            ),
            (
                "Data/nyankoPictureBookData_EffectAbility.csv",
                b"55,84,2,41,0,-1,-1\n66,85,2,57,9,-1,-1\n90,15,1,0,-1,0,1".to_vec(),
            ),
            (
                "res/nyankoPictureBook2_ja.csv",
                title("新しい味方名").into_bytes(),
            ),
            (
                "res/EnemyPictureBook2_ja.csv",
                title("新しい敵名").into_bytes(),
            ),
            (
                "ImageData/img015.imgcut",
                b"[imgcut]\n0\nimg015.png\n1\n0,0,1,1".to_vec(),
            ),
            (
                "Image/img015.png",
                include_bytes!("fixtures/pixel.png").to_vec(),
            ),
        ] {
            let path = format!("{region}/Local/{local}/{logical}");
            write(root, &path, &bytes)?;
            files.insert(
                logical.into(),
                json!({
                    "path":path, "size":bytes.len(), "sha256":hash(&bytes), "sourceKind":"local",
                }),
            );
        }
    }
    let mut inputs = json!({});
    if storage == Some(2) {
        let audio = b"fixture";
        let path = format!("overrides/{region}/music/snd001.ogg");
        write(root, &path, audio)?;
        files.insert(
            "music/snd001.ogg".into(),
            json!({"path":path,"size":audio.len(),"sha256":hash(audio),"sourceKind":"music"}),
        );
        let path = format!("overrides/{region}/music-sources.json");
        write(root, &path, b"{}")?;
        inputs["music-sources.json"] = json!({"path":path,"size":2,"sha256":hash(b"{}")});
    }
    let artifacts = [
        (
            "indexes/assets.json",
            json!({"header":header,"files":files}),
        ),
        (
            "site/characters.json",
            json!({"header":header,"units":[{"id":"000","forms":[{"name":"ネコ","description":"検証用"},{"name":"ネコ2","description":"第2"},{"name":"ネコ3","description":"第3"}]}]}),
        ),
    ];
    let folder = if storage == Some(2) {
        "1"
    } else {
        "fixture-build"
    };
    let generated = format!("generated/{region}/datasets/{folder}");
    let mut descriptors = serde_json::Map::new();
    for (name, value) in artifacts {
        let bytes = serde_json::to_vec(&value)?;
        write(root, &format!("{generated}/{name}"), &bytes)?;
        descriptors.insert(
            name.into(),
            json!({"size":bytes.len(),"sha256":hash(&bytes)}),
        );
    }
    let manifest =
        serde_json::to_vec(&json!({"header":header,"artifacts":descriptors,"inputs":inputs}))?;
    write(root, &format!("{generated}/manifest.json"), &manifest)?;
    let mut current = header;
    if let Some(version) = storage {
        current["storageVersion"] = json!(version);
    }
    current["status"] = json!("verified");
    current["generatedPath"] = json!(generated);
    current["manifestSha256"] = json!(hash(&manifest));
    write(
        root,
        &format!("metadata/{region}/current.json"),
        &serde_json::to_vec(&current)?,
    )?;
    Ok(())
}

#[test]
fn import_uses_new_book_metadata_without_assigning_the_new_effect() -> Result<()> {
    let temp = Fixture(std::env::temp_dir().join(format!(
        "kbcs-book-{}-{}",
        std::process::id(),
        SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos()
    )));
    let assets = temp.0.join("assets");
    let root = temp.0.join("data");
    fs::create_dir_all(&assets)?;
    git(&assets, &["init", "-q"]);
    source(&assets, "jp")?;
    commit(&assets);
    import::import(assets.to_str().unwrap(), &root, "jp", |_| {})?;
    let old = Database::open(&root, "jp")?;
    fixture_layout(&assets, "jp", None, "fixture", true)?;
    commit(&assets);
    import::import(assets.to_str().unwrap(), &root, "jp", |_| {})?;
    let db = Database::open(&root, "jp")?;
    assert!(kbcs_data::support::picture_book_extensions(&old)?.is_empty());
    // 原本のフォルダを移動しても、変換器で保持した同一版の素材だけで表示できる。
    fs::rename(&assets, temp.0.join("moved"))?;
    let view = kbcs_data::enemies::catalog(&db, "jp")?;
    let icons = &view["propertyAtlas"]["icons"];
    assert_eq!(icons["white"], json!([0, 0, 1, 1]));
    assert!(icons["aku"].is_null());
    assert_eq!(icons["colossus"], json!([0, 0, 1, 1]));
    let item = &view["pictureBookExtensions"][0];
    assert_eq!(item["id"], 90);
    assert_eq!(item["support"], "unsupported");
    assert_eq!(item["label"], "新しい味方名");
    assert_eq!(item["enemyLabel"], "新しい敵名");
    assert_eq!(item["icon"], json!({"x":0,"y":0,"width":1,"height":1}));
    let abilities = view["enemies"][0]["abilities"].as_array().unwrap();
    // 検索候補と詳細の両方へ出し、従来のフラグも保持する。
    let effect = json!({"key":"self-destruct","label":"自爆"});
    assert_eq!(view["enemies"][0]["selfDestruct"], true);
    assert!(abilities.contains(&effect));
    assert!(view["abilities"].as_array().unwrap().contains(&effect));
    assert_eq!(view["enemies"][1]["selfDestruct"], false);
    let other = view["enemies"][1]["abilities"].as_array().unwrap();
    assert!(!other.contains(&effect));
    let damage_null = json!({"key":"damage-null","label":"ダメージ無効"});
    assert_eq!(view["enemies"][0]["invulnerable"], false);
    assert!(!abilities.contains(&damage_null));
    assert_eq!(view["enemies"][1]["invulnerable"], true);
    assert!(other.contains(&damage_null));
    assert!(view["abilities"].as_array().unwrap().contains(&damage_null));
    assert!(icons["damage-null"].is_null());
    assert_eq!(view["enemies"][1]["species"], json!(["villain"]));
    let species = json!({"key":"villain","label":"怪人"});
    assert!(view["species"].as_array().unwrap().contains(&species));
    let extra: Vec<_> = abilities
        .iter()
        .filter(|entry| entry["support"] == "unsupported")
        .collect();
    assert_eq!(extra.len(), 1);
    assert_eq!(extra[0]["column"], 117);
    assert_eq!(extra[0]["value"], 57);
    assert_ne!(extra[0]["label"], item["enemyLabel"]);
    assert_eq!(
        kbcs_data::maintenance::summary(&root, "jp")?["pictureBookExtensions"][0],
        *item
    );
    Ok(())
}

#[test]
fn import_is_offline_repeatable_region_safe_and_preserves_old_db_on_failure() -> Result<()> {
    let temporary = Fixture(std::env::temp_dir().join(format!(
        "kbcs-test-{}-{}",
        std::process::id(),
        SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos()
    )));
    let assets = temporary.0.join("assets");
    let root = temporary.0.join("data");
    fs::create_dir_all(&assets)?;
    git(&assets, &["init", "-q"]);
    source(&assets, "jp")?;
    source(&assets, "en")?;
    commit(&assets);
    let first = import::import(assets.to_str().unwrap(), &root, "jp", |_| {})?;
    let old = Database::open(&root, "jp")?;
    // 図鑑CSVも画像もない旧データで、敵一覧と検索用データは引き続き利用可能。
    let enemy_view = kbcs_data::enemies::catalog(&old, "jp")?;
    assert_eq!(enemy_view["pictureBookExtensions"], json!([]));
    assert_eq!(enemy_view["propertyAtlas"]["icons"], json!({}));
    let search = kbcs_data::view::search_index(&old, "jp")?;
    assert!(search.get("pictureBookExtensions").is_none());
    assert_eq!(search["propertyAtlas"]["icons"], json!({}));

    assert_eq!(
        kbcs_data::stage_media::scene_source(&old, 1001)?["files"]["Data/bg1001.json"],
        ""
    );
    let motion = kbcs_data::motions::manifest(&old, "jp", "unit", 0, 0)?;
    assert_eq!(motion["body"]["image"], "Number/000_f.png");
    assert_eq!(
        motion["body"]["animations"],
        json!([
            {"key":"00","name":"移動","path":"ImageData/000_f00.maanim"},
            {"key":"_entry","name":"_entry","path":"ImageData/000_f_entry.maanim"}
        ])
    );
    assert!(old.source("ImageData/000_foreign.maanim").is_ok());
    assert!(
        !motion["files"]
            .as_array()
            .unwrap()
            .iter()
            .any(|file| file["path"] == "ImageData/000_foreign.maanim")
    );
    let choices = kbcs_data::motions::choices(&old, "jp", "unit")?;
    assert_eq!(choices["entries"][0]["id"], 0);
    assert_eq!(choices["entries"][0]["forms"][0]["index"], 0);
    assert!(kbcs_data::motions::choices(&old, "jp", "effect").is_err());
    assert!(
        motion["files"]
            .as_array()
            .unwrap()
            .iter()
            .any(|v| v["path"] == "Number/000_f.png"
                && v["sha256"] == hash(include_bytes!("fixtures/pixel.png")))
    );
    assert!(kbcs_data::motions::manifest(&old, "jp", "unit", 0, 4).is_err());
    let effect = kbcs_data::effects::manifest(&old, "skill_shield_e")?;
    assert_eq!(effect["character"]["name"], "生き残り（敵）");
    assert_eq!(effect["body"]["image"], "Image/skill010.png");
    assert_eq!(effect["body"]["animations"].as_array().unwrap().len(), 1);
    assert_eq!(
        effect["body"]["animations"][0]["path"],
        "ImageData/skill_shield_e.maanim"
    );
    assert!(kbcs_data::effects::manifest(&old, "../skill_shield_e").is_err());
    let background = kbcs_data::effects::manifest(&old, "bg_fixture")?;
    assert_eq!(background["body"]["image"], "Image/bg_alias.png");
    assert!(
        background["body"]["animations"]
            .as_array()
            .unwrap()
            .is_empty()
    );

    assert_eq!(old.search("jp", "ねこ", false)?.len(), 1);
    assert_eq!(old.search("jp", "０００", false)?.len(), 1);
    let form = old.form("jp", 0, 0)?;
    assert_eq!(form.raw.get(13), Some(&Some(8)));
    assert_eq!(form.raw.get(14), None);
    assert_eq!(form.attack_cycle, None);
    let talents = kbcs_data::talents::read(&old.connection, "jp", 0)?;
    assert_eq!(talents.len(), 2);
    assert_eq!(
        talents[0].values,
        [[10, 0, 0, 0], [8, 0, 0, 0], [5, 0, 0, 0]]
    );
    assert_eq!(talents[0].costs, [5, 10, 15]);
    assert_eq!(talents[0].description, "速度\n検証");
    assert_eq!(talents[1].values, [[20, 0, 0, 0]]);
    assert_eq!(talents[1].targets, ["red"]);
    assert_eq!(talents[1].limit, 1);
    let progression = kbcs_data::progression::read(&old.connection, "jp", 0)?;
    assert_eq!(progression[0].description, "日本編,第1章\n条件\n確認");
    assert_eq!(progression[0].stages.len(), 3);
    assert_eq!(progression[2].stages.len(), 3);
    assert_eq!(progression[0].stages[2].map, 39000);
    assert_eq!(progression[2].stages[1].stage_name, "第2ステージ");
    assert_eq!(progression[1].level, 10);
    assert_eq!((progression[2].level, progression[2].xp), (30, 12345));
    assert_eq!(
        progression[2]
            .materials
            .iter()
            .map(|material| (material.id, material.count))
            .collect::<Vec<_>>(),
        [(1, 2), (2, 1)]
    );
    assert!(progression[2].materials[0].icon.is_none());
    let combos = kbcs_data::combos::read(&old.connection, "jp")?;
    assert_eq!(combos[0].group_name, "Fixture group");
    let enemies = kbcs_data::enemies::read(&old.connection, "jp")?;
    assert_eq!(enemies.len(), 2);
    assert_eq!(
        (enemies[0].id, enemies[0].hp, enemies[0].attack_cycle),
        (0, 90, Some(47))
    );
    assert_eq!(enemies[0].attacks[0].damage, 8);
    assert_eq!(enemies[0].description, "説明\n検証");
    assert_eq!(enemies[1].name, "敵 1");
    assert_eq!(enemies[1].attack_cycle, None);
    let stages = kbcs_data::stages::catalog(&old, "jp")?;
    let index = kbcs_data::stages::search_catalog(&old, "jp")?;
    let canonical = |mut value: Value| {
        for stage in value["stages"].as_array_mut().unwrap() {
            for key in [
                "spawns",
                "rawHeader",
                "rawSettings",
                "rawRewards",
                "source",
                "metadataRow",
            ] {
                stage.as_object_mut().unwrap().remove(key);
            }
            if let Some(flags) = stage["flags"].as_array_mut() {
                flags.sort_by_key(Value::to_string);
            }
            if let Some(patterns) = stage["patterns"].as_array_mut() {
                for pattern in patterns {
                    if let Some(flags) = pattern["flags"].as_array_mut() {
                        flags.sort_by_key(Value::to_string);
                    }
                }
            }
        }
        value
    };
    assert_eq!(canonical(index), canonical(stages.clone()));
    assert_eq!(stages["maps"][0]["stars"], json!([100, 150, 200, 300]));
    assert_eq!(stages["maps"][0]["limits"][0]["rarities"], 6);
    let stage = &stages["stages"][0];
    assert_eq!(stage["spawns"].as_array().unwrap().len(), 2);
    let spawn = &stage["spawns"][0];
    assert_eq!(
        spawn["native"],
        json!([2, 0, -14, 6, 18, 300, 0, 9, 2, 0, 0, -17, 1, 3])
    );
    assert_eq!(spawn["health"], 0);
    assert_eq!(spawn["attack"], -17);
    assert_eq!(spawn["sourceRow"], 3);
    assert_eq!(spawn["raw"][14], "");
    assert_eq!(stage["drops"][0]["chance"], Value::Null);
    assert_eq!(stage["drops"][0]["weight"], 30);
    assert_eq!(stages["rewards"]["1"]["name"], "実1");
    assert_eq!(stages["rewards"]["1"]["icon"], "Image/gatyaitemD_08_f.png");
    assert_eq!(stage["metadataRow"], 3);
    assert_eq!(stage["difficulty"], 1.2);
    let score = stages["stages"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["id"] == "S000-0")
        .unwrap();
    assert_eq!(score["formation"]["choices"][0]["units"][0]["level"], 5);
    assert_eq!(score["formation"]["choices"][0]["units"][0]["plus"], 2);
    assert_eq!(score["drops"].as_array().unwrap().len(), 1);
    assert_eq!(score["scoreRewards"][0]["score"], 8500);
    assert_eq!(score["clearRewards"][0]["clear"], 2);
    assert_eq!(score["spawns"][0]["interval"], json!([600, 300]));
    assert_eq!(score["spawns"][0]["raw"][10], ".");
    let future = stages["stages"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["id"] == "ITF1-0")
        .unwrap();
    assert_eq!(future["scoreRewards"][0]["score"], 8500);
    assert_eq!(
        stages["stages"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|v| v["map"] == "ITF1")
            .count(),
        1
    );
    let labyrinth = stages["stages"]
        .as_array()
        .unwrap()
        .iter()
        .find(|v| v["id"] == "L000-0")
        .unwrap();
    assert_eq!(labyrinth["variants"].as_array().unwrap().len(), 1);
    assert!(labyrinth["width"].is_null());
    let variant = kbcs_data::stages::variant(&old, "jp", "L000", 0, "Data/stageL000_100.csv")?;
    assert_eq!(variant["width"], 4500);
    assert_eq!(variant["energy"], 20);
    assert!(kbcs_data::stages::variant(&old, "jp", "L000", 0, "Data/stageRN000_00.csv").is_err());
    for (map, path, width) in [
        ("L000", "Data/stageL000_100.csv", 4500),
        ("D000", "Data/stageRN000_00.csv", 5800),
    ] {
        let battle = kbcs_data::stages::variant_catalog(&old, "jp", map, 0, path)?;
        let flat = kbcs_data::stages::variant(&old, "jp", map, 0, path)?;
        assert_eq!(battle["maps"][0]["key"], map);
        assert_eq!(battle["stages"], json!([flat]));
        assert_eq!(flat["index"], 0);
        assert_eq!(flat["width"], width);
        assert_eq!(flat["patternSource"], path);
        assert!(kbcs_data::stages::variant_catalog(&old, "jp", map, 1, path).is_err());
    }
    let index = kbcs_data::stages::search_catalog(&old, "jp")?;
    assert!(index["stages"][0].get("spawns").is_none());
    let selected = kbcs_data::stages::catalog_map(&old, "jp", Some("L000"))?;
    assert_eq!(selected["maps"].as_array().unwrap().len(), 1);
    assert_eq!(selected["maps"][0]["key"], "L000");
    let expected: Vec<_> = stages["stages"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|stage| stage["map"] == "L000")
        .map(|stage| &stage["id"])
        .collect();
    assert!(!expected.is_empty());
    assert_eq!(selected["maps"][0]["stages"], json!(expected));
    assert!(kbcs_data::stages::catalog_map(&old, "jp", Some("unknown")).is_err());
    let materials = &stages["maps"][0]["materials"];
    assert_eq!(materials["multipliers"], json!([0.75, 1.0, 1.0, 1.0]));
    assert_eq!(materials["counts"].as_array().unwrap().len(), 8);
    assert_eq!(
        materials["weights"],
        json!([13, 0, 13, 13, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    );
    assert_eq!(materials["items"][1]["id"], 2);
    assert_eq!(materials["sourceRow"], 1);
    assert!(stage["rewards"].as_array().unwrap().contains(&json!(2)));
    assert_eq!(stages["rewards"]["3"]["name"], "素材3");
    assert_eq!(combos.len(), 1);
    assert_eq!(combos[0].effect, "攻撃力アップ【小】");
    assert_eq!(
        kbcs_data::combos::effects(&old.connection, "jp")?[0].values,
        [10, 15, 20]
    );
    assert_eq!((combos[0].members[0].id, combos[0].members[0].form), (0, 1));
    assert!(
        !form
            .properties
            .iter()
            .any(|property| property.key == "spirit")
    );
    let alternate_form = old.form("jp", 0, 2)?;
    let alternate = alternate_form
        .properties
        .iter()
        .find(|property| property.key == "alternate-respawn")
        .unwrap();
    assert_eq!(alternate.columns, [118]);
    assert_eq!(alternate.values, [Some(50)]);
    assert_eq!(
        first.database,
        import::import(assets.to_str().unwrap(), &root, "jp", |_| {})?.database
    );
    import::import(assets.to_str().unwrap(), &root, "en", |_| {})?;
    let before = fs::read(root.join("current.json"))?;
    let catalog: Value = serde_json::from_slice(&before)?;
    assert!(catalog["regions"]["jp"] != catalog["regions"]["en"]);
    write(&assets, "jp/Local/fixture/Data/unit001.csv", b"CORRUPTED")?;
    commit(&assets);
    assert!(import::import(assets.to_str().unwrap(), &root, "jp", |_| {}).is_err());
    assert_eq!(before, fs::read(root.join("current.json"))?);
    assert_eq!(old.form("jp", 0, 0)?.hp, 100);
    fs::rename(&assets, temporary.0.join("assets-offline"))?;
    assert_eq!(Database::open(&root, "jp")?.form("jp", 0, 0)?.hp, 100);
    Ok(())
}

#[test]
fn git_import_checks_storage_layout_and_music_provenance() -> Result<()> {
    let temporary = Fixture(std::env::temp_dir().join(format!(
        "kbcs-layout-{}-{}",
        std::process::id(),
        SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos()
    )));
    let assets = temporary.0.join("assets");
    let root = temporary.0.join("data");
    fs::create_dir_all(&assets)?;
    git(&assets, &["init", "-q"]);
    let location = assets.to_str().unwrap();
    source_layout(&assets, "jp", Some(2), "1")?;
    commit(&assets);
    import::import(location, &root, "jp", |_| {})?;
    let db = Database::open(&root, "jp")?;
    assert_eq!(db.metadata()?["build_id"], "fixture-build");
    assert_eq!(db.metadata()?["dataset_id"], "fixture");
    assert_eq!(db.source("music/snd001.ogg")?.3, b"fixture");
    assert_eq!(db.source("overrides/jp/music-sources.json")?.3, b"{}");
    let before = fs::read(root.join("current.json"))?;
    for (version, local, reason) in [
        (2, "2", "採用元が対象版の外です"),
        (3, "fixture", "未対応の原本配置です"),
    ] {
        source_layout(&assets, "jp", Some(version), local)?;
        commit(&assets);
        let error = kbcs_data::source::Source::open(location)?
            .dataset("jp")
            .err()
            .unwrap();
        assert!(error.to_string().contains(reason));
        assert!(import::import(location, &root, "jp", |_| {}).is_err());
        assert_eq!(before, fs::read(root.join("current.json"))?);
    }
    Ok(())
}

#[test]
fn raw_columns_and_paths_do_not_silently_change() -> Result<()> {
    assert_eq!(
        animation_length(b"[modelanim:animation]\n1\n1\n0,0\n2\n-1,0\n2,0")?,
        Some(3)
    );
    let rows = numeric_rows(b"0,,7, // comment\n-1,2,3\n")?;
    assert_eq!(rows[0].1, vec![Some(0), None, Some(7), None]);
    assert!(numeric_rows(b"0,unknown").is_err());
    for path in ["../outside", "a/../b", "C:/x", "a\\b", "a//b"] {
        assert!(safe_path(path).is_err());
    }
    Ok(())
}

fn integrated_fixture() -> Result<Fixture> {
    use kbcs_data::{
        releases,
        source::{Descriptor, Source},
    };
    let temporary = Fixture(std::env::temp_dir().join(format!(
        "kbcs-integrated-{}-{}",
        std::process::id(),
        SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos()
    )));
    let legacy = temporary.0.join("legacy");
    fs::create_dir_all(&legacy)?;
    git(&legacy, &["init", "-q"]);
    source(&legacy, "jp")?;
    commit(&legacy);
    let original = Source::open(legacy.to_str().unwrap())?;
    let dataset = original.dataset("jp")?;
    let integrated = temporary.0.join("integrated");
    let mut files = std::collections::BTreeMap::new();
    for (logical, descriptor) in dataset.files {
        let bytes = original.checked(&descriptor)?;
        write(&integrated, &logical, &bytes)?;
        files.insert(
            logical.clone(),
            Descriptor {
                path: logical,
                ..descriptor
            },
        );
    }
    let explanation = "res/Unit_Explanation1_ja.csv";
    let bytes =
        "ネコ,原本の説明\nネコビルダー,第2\nネコモヒカン,第3\n先行した説明,能力行なし".as_bytes();
    write(&integrated, explanation, bytes)?;
    files.insert(
        explanation.into(),
        Descriptor {
            path: explanation.into(),
            sha256: hash(bytes),
            size: bytes.len() as u64,
            source_kind: "integrated".into(),
        },
    );
    let slot_path = "Data/equipmentslot.csv";
    let slot_bytes = b"// header\n0,2,0,1";
    write(&integrated, slot_path, slot_bytes)?;
    files.insert(
        slot_path.into(),
        Descriptor {
            path: slot_path.into(),
            sha256: hash(slot_bytes),
            size: slot_bytes.len() as u64,
            source_kind: "integrated".into(),
        },
    );
    let release = releases::Release {
        tag_name: "integrated-jp-fixture".into(),
        published_at: "2026-10-29T00:00:00Z".into(),
        html_url: String::new(),
        draft: false,
        assets: Vec::new(),
    };
    let manifest = releases::Manifest {
        schema_version: 1,
        header: dataset.current.header,
        revision: original.revision,
        repository: releases::DATA_REPOSITORY.into(),
        tag: release.tag_name.clone(),
        archives: Default::default(),
        delta: None,
    };
    write(
        &integrated,
        "release.json",
        &serde_json::to_vec(&releases::Installed {
            release: releases::DataRelease { release, manifest },
            files,
        })?,
    )?;
    Ok(temporary)
}

#[test]
fn managed_update_counts_checked_files_and_finished_units_per_batch() -> Result<()> {
    use kbcs_data::{releases, source::Descriptor};

    #[derive(Default)]
    struct Events(std::sync::Mutex<Vec<(Option<String>, Value)>>);

    impl releases::Reporter for Events {
        fn report(&self, message: Option<String>, progress: Option<releases::Progress>) {
            self.0.lock().unwrap().push((message, json!(progress)));
        }
    }

    let temporary = integrated_fixture()?;
    let root = temporary.0.join("data");
    let managed = root.join("assets/releases/integrated-jp-fixture");
    fs::create_dir_all(managed.parent().unwrap())?;
    fs::rename(temporary.0.join("integrated"), &managed)?;
    let mut installed = releases::installed(&managed)?;
    // 8並列で複数回の進捗通知を通す。原本の選別前の総件数は使わない。
    for id in 0..205 {
        let path = format!("Data/check{id}.txt");
        let bytes = path.as_bytes();
        write(&managed, &path, bytes)?;
        installed.files.insert(
            path.clone(),
            Descriptor {
                size: bytes.len() as u64,
                sha256: hash(bytes),
                path,
                source_kind: "integrated".into(),
            },
        );
    }
    write(&managed, "release.json", &serde_json::to_vec(&installed)?)?;
    let events = Events::default();
    let run = |repair| {
        import::import_with_progress(managed.to_str().unwrap(), &root, "jp", &events, repair)
    };
    let report = run(false).context("初回取り込み")?;
    let log = events.0.lock().unwrap().drain(..).collect::<Vec<_>>();
    assert!(log.last().is_some_and(|(_, p)| p.is_null()));
    let mut largest = 0;
    let mut units = 0;
    for batch in log.split(|(_, p)| p.is_null()).filter(|b| !b.is_empty()) {
        let start = &batch[0].1;
        let total = start["total"].as_u64().unwrap();
        assert_eq!(start["completed"], 0);
        assert_eq!(batch.last().unwrap().1["completed"], total);
        assert!(
            batch
                .windows(2)
                .all(|pair| pair[0].1["completed"].as_u64().unwrap()
                    < pair[1].1["completed"].as_u64().unwrap())
        );
        if start["phase"] == "source" {
            assert_eq!(start["unit"], "files");
            largest = largest.max(total);
        } else {
            assert_eq!(start["phase"], "unit");
            assert_eq!(start["unit"], "units");
            units += total;
        }
    }
    assert!(largest >= 205);
    assert_eq!(units, report.units as u64);
    assert!(
        log.iter()
            .any(|(m, _)| m.as_deref() == Some("キャラ取り込み: 1/1"))
    );
    run(false).context("完成DBの再利用")?;
    assert!(events.0.lock().unwrap().drain(..).all(|(_, p)| p.is_null()));
    // 同サイズの破損を検出する。排他の失敗など、検査前のエラーで通さない。
    write(&managed, "Data/check0.txt", b"Data/checkX.txt")?;
    let error = run(true).expect_err("再構築で破損した原本を検出しませんでした");
    assert_eq!(
        error.root_cause().to_string(),
        "サイズ/SHA-256不一致: Data/check0.txt",
        "再構築: {error:#}"
    );
    let log = events.0.lock().unwrap();
    assert!(log.iter().any(|(_, p)| p["phase"] == "source"));
    assert!(log.last().is_some_and(|(_, p)| p.is_null()));
    Ok(())
}

#[test]
fn integrated_layout_uses_raw_names_without_git() -> Result<()> {
    let temporary = integrated_fixture()?;
    let root = temporary.0.join("data");
    let integrated = temporary.0.join("integrated");
    let explanation = "res/Unit_Explanation1_ja.csv";
    import::import(integrated.to_str().unwrap(), &root, "jp", |_| {})?;
    let database = Database::open(&root, "jp")?;
    let form = database.form("jp", 0, 2)?;
    assert_eq!(form.name, "ネコモヒカン");
    assert_eq!(form.name_source, explanation);
    assert_eq!(kbcs_data::equipment::capacities(&database)?[&0], 2);
    assert_eq!(database.metadata()?["release_tag"], "integrated-jp-fixture");
    let before = fs::read(root.join("current.json"))?;
    write(&integrated, explanation, b"corrupt")?;
    assert!(import::import(integrated.to_str().unwrap(), &root, "jp", |_| {}).is_err());
    assert_eq!(before, fs::read(root.join("current.json"))?);
    Ok(())
}

#[test]
fn studio_reads_only_installed_motion_for_the_selected_snapshot() -> Result<()> {
    use kbcs_data::motions::studio::Request;
    let temporary = integrated_fixture()?;
    let root = temporary.0.join("data");
    let manual = temporary.0.join("integrated");
    import::import(manual.to_str().unwrap(), &root, "jp", |_| {})?;
    let db = Database::open(&root, "jp")?;
    let metadata = db.metadata()?;
    let input = json!({"kind":"unit","id":0,"form":0,"motion":"static","file":"png",
        "region":"jp","version":metadata["version"],"buildId":metadata["build_id"],"revision":metadata["revision"]});
    let read = |value: Value| -> Result<Option<Vec<u8>>> {
        serde_json::from_value::<Request>(value)?.read(&db, &root, "jp")
    };
    let pixel = include_bytes!("fixtures/pixel.png");
    assert_eq!(read(input.clone())?.as_deref(), Some(pixel.as_slice()));
    let mut model = input.clone();
    model["file"] = json!("mamodel");
    assert!(read(model)?.unwrap().starts_with(b"[modelanim:model]"));
    for (key, value) in [
        ("revision", json!("other")),
        ("buildId", json!("other")),
        ("form", json!(4)),
        ("kind", json!("effect")),
        ("id", json!(-1)),
        ("file", json!("../image")),
        ("file", json!("maanim")),
        ("motion", json!("99")),
        ("path", json!("user/data")),
    ] {
        let mut wrong = input.clone();
        wrong[key] = value;
        assert!(read(wrong).is_err(), "{key}");
    }
    let image = manual.join("Number/000_f.png");
    fs::write(&image, b"corrupt")?;
    assert!(read(input.clone()).is_err());
    fs::remove_file(&image)?;
    assert!(read(input.clone())?.is_none());
    let cache = root.join("assets/objects").join(hash(pixel));
    fs::create_dir_all(cache.parent().unwrap())?;
    fs::write(&cache, pixel)?;
    assert_eq!(read(input)?.as_deref(), Some(pixel.as_slice()));
    Ok(())
}

#[test]
fn same_tag_never_masks_manual_originals() -> Result<()> {
    use kbcs_data::{maintenance, source::asset};
    let temporary = integrated_fixture()?;
    let root = temporary.0.join("data");
    let manual = temporary.0.join("integrated");
    let managed = root.join("assets/releases/integrated-jp-fixture");
    let image = "Number/000_f.png";
    let pixel = include_bytes!("fixtures/pixel.png");
    import::import(manual.to_str().unwrap(), &root, "jp", |_| {})?;
    let db = Database::open(&root, "jp")?;
    write(&managed, image, b"wrong")?;
    assert_eq!(asset(&db, &root, image)?, pixel);
    let report = maintenance::verify(&root, "jp", |_| {})?;
    assert_eq!(report["ok"], true);
    assert_eq!(report["managedRelease"], false);
    write(&managed, image, pixel)?;
    write(&manual, image, b"corrupt")?;
    assert!(asset(&db, &root, image).is_err());
    assert_eq!(maintenance::verify(&root, "jp", |_| {})?["ok"], false);
    Ok(())
}

#[test]
fn same_tag_import_respects_the_selected_folder() -> Result<()> {
    let temporary = integrated_fixture()?;
    let root = temporary.0.join("data");
    let manual = temporary.0.join("integrated");
    let managed = root.join("assets/releases/integrated-jp-fixture");
    let files = kbcs_data::releases::installed(&manual)?.files;
    for name in files.keys().map(String::as_str).chain(["release.json"]) {
        write(&managed, name, &fs::read(manual.join(name))?)?;
    }
    for directory in [&managed, &manual, &managed] {
        let path = directory.to_str().unwrap();
        let report = import::import(path, &root, "jp", |_| {})?;
        let metadata = Database::open(&root, "jp")?.metadata()?;
        assert_eq!(Path::new(&metadata["origin"]), directory.canonicalize()?);
        let (resolved, is_managed) = kbcs_data::source::snapshot_origin(&root, &metadata)?;
        assert_eq!(
            Path::new(&resolved).canonicalize()?,
            directory.canonicalize()?
        );
        assert_eq!(is_managed, directory == &managed);
        assert_eq!(
            report.database,
            import::import(path, &root, "jp", |_| {})?.database
        );
    }
    // 保存先の移設後も、以前の絶対パスではなく移設先の配布版を開く。
    let moved = temporary.0.join("moved");
    fs::rename(&root, &moved)?;
    let db = Database::open(&moved, "jp")?;
    let (location, managed) = kbcs_data::source::snapshot_origin(&moved, &db.metadata()?)?;
    assert!(managed);
    assert_eq!(
        Path::new(&location),
        moved.join("assets/releases/integrated-jp-fixture")
    );
    assert_eq!(
        kbcs_data::source::asset(&db, &moved, "Number/000_f.png")?,
        include_bytes!("fixtures/pixel.png")
    );
    let report = kbcs_data::maintenance::verify(&moved, "jp", |_| {})?;
    assert_eq!(report["ok"], true);
    assert_eq!(report["managedRelease"], true);
    Ok(())
}

// 配布用の10 ZIPをローカルキャッシュに置き、GUI と同じ取得・展開・公開経路を通す。
fn cached_release(root: &Path, integrated: &Path) -> Result<kbcs_data::releases::DataRelease> {
    use kbcs_data::releases::{self, Archive, Asset};
    use std::io::{Cursor, Write};
    let index = releases::installed(integrated)?;
    let mut data = index.release;
    for folder in [
        "Data",
        "res",
        "Image",
        "ImageData",
        "Unit",
        "Map",
        "Number",
        "assets",
        "music",
        "Download",
    ] {
        let mut zip = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let mut count = 0;
        let mut size = 0;
        let prefix = format!("{folder}/");
        zip.add_directory(&prefix, zip::write::SimpleFileOptions::default())?;
        for path in index.files.keys().filter(|path| path.starts_with(&prefix)) {
            let bytes = fs::read(integrated.join(path))?;
            zip.start_file(path, zip::write::SimpleFileOptions::default())?;
            zip.write_all(&bytes)?;
            count += 1;
            size += bytes.len() as u64;
        }
        let bytes = zip.finish()?.into_inner();
        let sha256 = hash(&bytes);
        write(root, &format!("updates/downloads/{sha256}.zip"), &bytes)?;
        let file = format!("{folder}.zip");
        let url = format!(
            "https://github.com/{}/releases/download/{}/{file}",
            releases::DATA_REPOSITORY,
            data.release.tag_name
        );
        data.release.assets.push(Asset {
            name: file.clone(),
            size: bytes.len() as u64,
            browser_download_url: url.clone(),
            digest: Some(format!("sha256:{sha256}")),
        });
        data.manifest.archives.insert(
            folder.to_owned(),
            Archive {
                file,
                size: bytes.len() as u64,
                sha256,
                file_count: count,
                uncompressed_size: size,
                url,
            },
        );
    }
    Ok(data)
}

#[test]
fn managed_install_holds_update_lock_and_rejects_stale_candidates_before_download() -> Result<()> {
    use kbcs_data::releases;
    let temp = integrated_fixture()?;
    let root = temp.0.join("data");
    let data = cached_release(&root, &temp.0.join("integrated"))?;
    let install = |candidate, repair| {
        import::import_release_with_progress(candidate, &root, "jp", &|_| {}, repair)
    };
    let lock = releases::lock(&root.join("update.lock"))?;
    assert!(
        install(&data, false)
            .unwrap_err()
            .to_string()
            .contains("別のKenkou Battle Cats Simulator")
    );
    assert!(!root.join("assets/releases").exists());
    assert!(releases::pin_snapshot(&root).is_err());
    drop(lock);
    let battle = releases::pin_snapshot(&root)?;
    let editor = releases::pin_snapshot(&root)?;
    assert!(install(&data, false).is_err());
    drop(editor);
    assert!(install(&data, false).is_err());
    drop(battle);
    let result = install(&data, false)?;
    assert_eq!((result.units, result.forms), (1, 3));
    let pointer = root.join("current.json");
    let mut unchanged = fs::read(&pointer)?;
    unchanged.push(b'\n');
    fs::write(&pointer, &unchanged)?;
    assert_eq!(install(&data, false)?.database, result.database);
    assert_eq!(fs::read(&pointer)?, unchanged);
    let mut wrong_build = data.clone();
    wrong_build.manifest.header.build_id.push_str("-different");
    assert_eq!(releases::data_download_estimate(&data, &root).bytes, 0);
    assert!(releases::data_download_estimate(&wrong_build, &root).bytes > 0);
    let mut old = data.clone();
    old.manifest.header.version_code = 0;
    let mut outdated = data.clone();
    outdated.manifest.tag.push_str("-older");
    outdated.release.tag_name = outdated.manifest.tag.clone();
    outdated.release.published_at = "2026-10-28T00:00:00Z".into();
    let mut stale_tag = data.clone();
    stale_tag.release.published_at = outdated.release.published_at.clone();
    let mut replaced = data.clone();
    replaced.manifest.revision = "e".repeat(40);
    let metadata = Database::open(&root, "jp")?.metadata()?;
    for candidate in [&old, &outdated, &stale_tag, &replaced] {
        assert!(!candidate.can_replace(&metadata));
        for repair in [false, true] {
            let error = install(candidate, repair).expect_err("古い確認結果を導入");
            assert!(error.to_string().contains("更新を再確認"), "{error:#}");
        }
        assert_eq!(fs::read(&pointer)?, unchanged);
    }
    outdated.release.published_at = "2026-10-30T00:00:00Z".into();
    assert!(outdated.can_replace(&metadata));
    Ok(())
}

#[test]
fn publication_refuses_to_clobber_a_region_switched_during_import() -> Result<()> {
    let temp = integrated_fixture()?;
    let root = temp.0.join("data");
    let source = temp.0.join("integrated");
    let location = source.to_str().unwrap();
    let original = import::import(location, &root, "jp", |_| {})?;
    let pointer = root.join("current.json");
    let newer = root.join("official/jp-newer.sqlite");
    fs::copy(original.database, &newer)?;
    let switched = br#"{"regions":{"jp":"jp-newer.sqlite","en":"en-other.sqlite"}}"#;
    let result = import::rebuild(location, &root, "jp", |message| {
        if message.starts_with("キャラ取り込み:") {
            fs::write(&pointer, switched).unwrap();
        }
    });
    assert!(
        result
            .unwrap_err()
            .to_string()
            .contains("使用中のデータが変わりました")
    );
    assert_eq!(fs::read(pointer)?, switched);
    assert_eq!(kbcs_data::store::current_path(&root, "jp")?, newer);
    Ok(())
}

#[test]
fn interrupted_managed_rename_restores_only_a_verified_copy() -> Result<()> {
    use kbcs_data::releases;
    let tmp = integrated_fixture()?;
    let root = tmp.0.join("data");
    let source = tmp.0.join("integrated");
    let data = cached_release(&root, &source)?;
    let first = import::import_release_with_progress(&data, &root, "jp", &|_| {}, false)?;
    let releases = root.join("assets/releases");
    let destination = releases.join(&data.manifest.tag);
    let pending = releases.join(format!(".pending-{}", data.manifest.tag));
    let backup = releases.join(format!(".replaced-{}-4321", data.manifest.tag));
    let unrelated = releases.join(format!(".replaced-{}-not-a-pid", data.manifest.tag));
    let marker = "Data/unit001.csv";
    let bytes = fs::read(destination.join(marker))?;
    let pointer = fs::read(root.join("current.json"))?;
    // 未完了の退避先を誤削除しない。後続のテストでもネットワークに依存させない。
    write(&unrelated, "keep", b"do not remove")?;
    cached_release(&root, &source)?;
    let install = || -> Result<Vec<String>> {
        let events = std::sync::Mutex::new(Vec::new());
        let report = import::import_release_with_progress(
            &data,
            &root,
            "jp",
            &|msg| events.lock().unwrap().push(msg),
            false,
        )?;
        assert_eq!(report.database, first.database);
        assert_eq!(fs::read(root.join("current.json"))?, pointer);
        assert_eq!(fs::read(destination.join(marker))?, bytes);
        assert_eq!(fs::read(unrelated.join("keep"))?, b"do not remove");
        Ok(events.into_inner().unwrap())
    };
    // release.json まで完了後、公開 rename の直前に終了。
    fs::rename(&destination, &pending)?;
    let log = install()?;
    assert!(log.iter().any(|msg| msg.contains("復旧しました")));
    assert!(!log.iter().any(|msg| msg.starts_with("ZIP ")));
    assert!(!pending.exists());
    // 退避した直後に終了。新原本は同じ長さの破損で、退避版だけが正常。
    fs::rename(&destination, &backup)?;
    write(
        &pending,
        "release.json",
        &fs::read(backup.join("release.json"))?,
    )?;
    for name in releases::installed(&backup)?.files.keys() {
        write(&pending, name, &fs::read(backup.join(name))?)?;
    }
    write(&pending, marker, &vec![0; bytes.len()])?;
    let log = install()?;
    assert!(log.iter().any(|msg| msg.contains("復旧しました")));
    assert!(!log.iter().any(|msg| msg.starts_with("ZIP ")));
    assert!(!backup.exists());
    // 破損した候補しかない場合は ZIP を再検証して再展開する。
    fs::rename(&destination, &backup)?;
    write(&backup, marker, &vec![0; bytes.len()])?;
    let log = install()?;
    assert_eq!(log.iter().filter(|msg| msg.starts_with("ZIP ")).count(), 10);
    assert!(!log.iter().any(|msg| msg.contains("復旧しました")));
    assert!(backup.is_dir());
    Ok(())
}

#[cfg(unix)]
#[test]
fn interrupted_recovery_never_follows_directory_links() -> Result<()> {
    use kbcs_data::releases;
    let tmp = integrated_fixture()?;
    let root = tmp.0.join("data");
    let source = tmp.0.join("integrated");
    let data = cached_release(&root, &source)?;
    let release_dir = root.join("assets/releases");
    fs::create_dir_all(&release_dir)?;
    let pending = release_dir.join(format!(".pending-{}", data.manifest.tag));
    std::os::unix::fs::symlink(&source, &pending)?;
    let error = releases::install_data(&data, &root, &|_| {}).expect_err("リンクの復旧");
    assert!(error.to_string().contains("ディレクトリではありません"));
    assert!(source.join("release.json").is_file());
    assert!(pending.is_symlink());
    Ok(())
}

#[test]
fn retry_discards_only_the_recorded_unpublished_sqlite_and_pointer() -> Result<()> {
    let tmp = integrated_fixture()?;
    let root = tmp.0.join("data");
    let source = tmp.0.join("integrated");
    let run = || import::import(source.to_str().unwrap(), &root, "jp", |_| {});
    let report = run()?;
    let recorded = "official/pending-1234-123456789.sqlite";
    let unrecognized = "official/pending-1234-999.sqlite";
    write(&root, "update.lock", b"1234\n123456789\n")?;
    for path in [
        recorded,
        "official/pending-1234-123456789.sqlite-journal",
        "current-123456789.tmp",
        unrecognized,
    ] {
        write(&root, path, b"partial")?;
    }
    assert_eq!(run()?.database, report.database);
    assert!(!root.join(recorded).exists());
    assert!(!root.join(format!("{recorded}-journal")).exists());
    assert!(!root.join("current-123456789.tmp").exists());
    assert!(root.join(unrecognized).is_file());
    // 現在いずれかの地域から参照される DB は記録に合っても消さない。
    fs::copy(&report.database, root.join(recorded))?;
    let mut catalog = kbcs_data::store::catalog(&root)?;
    catalog
        .regions
        .insert("en".to_owned(), "pending-1234-123456789.sqlite".to_owned());
    write(&root, "current.json", &serde_json::to_vec(&catalog)?)?;
    write(&root, "update.lock", b"1234\n123456789\n")?;
    run()?;
    assert!(root.join(recorded).is_file());
    Ok(())
}
