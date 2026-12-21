// 背景一覧はインストール済みの読み取り専用スナップショットに固定する。
use crate::{stage_media, store::Database};
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};
use std::{collections::{BTreeMap, BTreeSet}, path::Path};

fn map_part(path: &str) -> Option<(u16, &str)> {
    let key = path.strip_prefix("Map/map")?.strip_suffix(".png")?;
    let (id, part) = key.split_once('_')?;
    if id.len() != 3 || part.len() != 2 || !id.bytes().chain(part.bytes()).all(|v| v.is_ascii_digit()) {
        return None;
    }
    Some((id.parse().ok()?, part))
}

// 通常マップの先頭列はマップ画像ID。EX(RE)は先頭列が報酬設定なので対象外。
fn map_header_id(header: &str) -> Option<u16> {
    let mut lines = header.trim_start_matches('\u{feff}').lines();
    let first = lines.find(|line| !line.trim().is_empty())?;
    let mut fields = first.split("//").next()?.trim().trim_end_matches(',').split(',');
    let id = fields.next()?.trim().parse::<u16>().ok()?;
    let remaining = fields
        .map(|field| field.trim().parse::<i64>())
        .collect::<Result<Vec<_>, _>>().ok()?;
    if !matches!(remaining.len(), 4..=11) {
        return None;
    }
    let _pattern = lines.next()?.split(',').next()?.trim().parse::<i64>().ok()?;
    Some(id)
}

#[derive(Clone, Copy)]
struct Placement {
    sheet: u8,
    x: i32,
    y: i32,
    cut: usize,
}

fn placement_rows(text: &str) -> BTreeMap<u16, (u16, Vec<Placement>)> {
    let mut lines = text.trim_start_matches('\u{feff}').lines();
    if !lines.next().is_some_and(|line| line.starts_with(
        "MapID\t画像番号\t1:MapPNG\t1:配置x\t1:配置y\t1:使用imgcutID"
    )) {
        return BTreeMap::new();
    }
    lines.filter_map(|line| {
        let cells = line.trim_end().split('\t').map(|field| field.trim().parse::<i32>())
            .collect::<Result<Vec<_>, _>>().ok()?;
        let (&id, rest) = cells.split_first()?;
        let (&alias, entries) = rest.split_first()?;
        if !(0..=999).contains(&id) || !(-1..=999).contains(&alias)
            || entries.is_empty() || entries.len() % 4 != 0 || entries.len() > 64 * 4 {
            return None;
        }
        let items = entries.chunks_exact(4).map(|c| {
            if !(0..=99).contains(&c[0]) || !(-50_000..=50_000).contains(&c[1])
                || !(-50_000..=50_000).contains(&c[2]) || !(0..=1023).contains(&c[3]) {
                return None;
            }
            Some(Placement {sheet:c[0] as u8,x:c[1],y:c[2],cut:c[3] as usize})
        }).collect::<Option<Vec<_>>>()?;
        Some((id as u16,(if alias == -1 { id } else { alias } as u16,items)))
    }).collect()
}

fn crop_for(id: u16, sheet: u8, index: usize, text: &str) -> Option<[i32;4]> {
    let mut lines = text.trim_start_matches('\u{feff}').lines();
    if lines.next()?.trim() != "[imgcut]" { return None; }
    let declared = lines.nth(1)?.trim();
    // この5個は同じ領域を使い回すため旧アトラス名がファイル内に残る。
    // 実際のPNGは配置表の画像番号とシート番号で選ぶ。
    let legacy_name = match (id, sheet) {
        (33,0) => "map023_00.png", (35,0) => "img035_00.png",
        (46,0) => "map032_00.png", (49,0) => "map000_00.png",
        (50,0) => "map001_00.png", _ => "",
    };
    if declared!=format!("map{id:03}_{sheet:02}.png")
        && (legacy_name.is_empty() || declared!=legacy_name) { return None; }
    if index >= lines.next()?.trim().parse::<usize>().ok()? { return None; }
    let crop: [i32;4] = lines.nth(index)?.split(',').take(4).map(|s| s.trim().parse())
        .collect::<Result<Vec<_>,_>>().ok()?.try_into().ok()?;
    let [x,y,w,h]=crop;
    (x>=0 && y>=0 && w>0 && h>0 && x.checked_add(w)?<=16_384
        && y.checked_add(h)?<=16_384).then_some(crop)
}

fn map_layout(placements: &[Placement], mut load_crop: impl FnMut(u8,usize)->Option<[i32;4]>) -> Option<Value> {
    let min_x=placements.iter().map(|p|p.x).min()?;
    let min_y=placements.iter().map(|p|p.y).min()?;
    let (mut width,mut height)=(0,0);
    let layers=placements.iter().map(|p| {
        let crop=load_crop(p.sheet,p.cut)?;
        let [_,_,w,h]=crop;
        let (x,y)=(p.x-min_x,p.y-min_y);
        width=width.max(x+w);
        height=height.max(y+h);
        Some(json!({"part":format!("{:02}",p.sheet),"x":x,"y":y,"width":w,"height":h,"crop":crop}))
    }).collect::<Option<Vec<_>>>()?;
    (width<=100_000 && height<=100_000)
        .then_some(json!({"width":width,"height":height,"layers":layers}))
}

pub fn catalog(database: &Database, root: &Path, region: &str, kind:&str) -> Result<Value> {
    ensure!(matches!(kind, "map" | "stage"),"背景一覧の種別が不正です");
    let metadata=database.metadata()?;
    let field=|name| metadata.get(name).with_context(||format!("背景一覧の版が不正です: {name}"));
    let (version,build,revision)=(field("version")?,field("build_id")?,field("revision")?);
    let conn=&database.connection;
    let pattern=if kind=="map" {"Map/map%.png"} else {"Image/bg%.png"};
    let mut assets=conn.prepare_cached("SELECT path FROM asset_reference WHERE path LIKE ?1 UNION SELECT path FROM source_file WHERE path LIKE ?1")?;
    let paths=assets.query_map([pattern],|r| r.get::<_,String>(0))?.collect::<rusqlite::Result<BTreeSet<_>>>()?;

    let rows = if kind=="map" {
        let mut parts=BTreeMap::<u16,Vec<_>>::new();
        for path in &paths {
            if let Some((id,part))=map_part(path) {
                parts.entry(id).or_default().push(json!({"id":part,"label":format!("パーツ {part}"),"path":path}));
            }
        }
        let load_local=|path:&str| crate::source::local_asset_at(database,root,path,build,revision)
            .ok().and_then(|bytes|String::from_utf8(bytes).ok());
        let layouts=load_local("Data/MapData_Image.tsv").map(|raw|placement_rows(&raw)).unwrap_or_default();
        let mut uses=BTreeMap::<u16,Vec<Value>>::new();
        let mut maps=conn.prepare_cached(
            "SELECT m.series,m.map_index,m.name,substr(CAST(f.bytes AS TEXT),1,2048)
             FROM stage_map m JOIN source_file f ON f.path=m.source_path
             WHERE m.region=?1 AND m.series <> 'EX' AND m.source_path LIKE 'Data/MapStageData%.csv' ORDER BY m.id")?;
        let input=maps.query_map([region],|r| Ok((r.get::<_,String>(0)?,r.get::<_,i64>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?)))?;
        for entry in input {
            let (series,index,name,source)=entry?;
            let key=crate::stages::map_key(&series,index);
            if let Some(id)=map_header_id(&source) {
                uses.entry(id).or_default().push(json!({"map":key,"name":name,"series":series}));
            }
        }
        let mut resolved=BTreeMap::new();
        for (id,(source_id,placements)) in layouts {
            let layout=map_layout(&placements,|sheet,index| {
                let path=format!("Map/map{source_id:03}_{sheet:02}.png");
                if !paths.contains(&path) { return None; }
                let text=load_local(&format!("ImageData/map{source_id:03}_{sheet:02}.imgcut"))?;
                // Crop bounds inside the decoded PNG are checked in the shared viewer.
                crop_for(source_id,sheet,index,&text)
            });
            if let Some(layout)=layout {
                if source_id!=id {
                    let sheets=placements.iter().map(|p|format!("{:02}",p.sheet)).collect::<BTreeSet<_>>();
                    if let Some(source_parts)=parts.get(&source_id) {
                        let referenced=source_parts.iter().filter(|p|p["id"].as_str()
                            .is_some_and(|part|sheets.contains(part))).cloned().collect();
                        parts.insert(id,referenced);
                    }
                }
                resolved.insert(id,layout);
            }
        }
        parts.into_iter().map(|(id,parts)| {
            json!({"id":id,"name":format!("マップ背景 {id:03}"),"parts":parts,"layout":resolved.remove(&id),
                "uses":uses.remove(&id).unwrap_or_default(),"usesScope":"catalog"})
        }).collect::<Vec<_>>()
    } else {
        let table=database.stored_source("Data/bg.csv")?.context("ステージ背景定義は未収録です")?.3;
        let mut uses=BTreeMap::<i64,Vec<Value>>::new();
        // 候補だけで使う背景も含め、同一ステージ/背景は1件にまとめる。
        // 本体も使う場合は「別パターン」として扱わない。
        let mut stages=conn.prepare_cached(
            "WITH source AS (
                SELECT map_id,stage_index,background,0 AS alternate
                FROM stage WHERE region=?1 AND background>=0
                UNION ALL
                SELECT v.map_id,v.stage_index,d.background,1
                FROM stage_variant v JOIN stage_definition d
                  ON v.region=d.region AND v.definition_path=d.path
                WHERE v.region=?1 AND d.background>=0
             )
             SELECT src.background,s.stage_index,s.name,m.series,m.map_index,m.name,min(src.alternate)
             FROM source src
             JOIN stage s ON s.region=?1 AND s.map_id=src.map_id AND s.stage_index=src.stage_index
             JOIN stage_map m ON m.region=s.region AND m.id=s.map_id
             GROUP BY src.background,m.id,s.stage_index ORDER BY m.id,s.stage_index")?;
        let entries=stages.query_map([region],|r| Ok((r.get::<_,i64>(0)?,r.get::<_,i64>(1)?,r.get::<_,String>(2)?,
            r.get::<_,String>(3)?,r.get::<_,i64>(4)?,r.get::<_,String>(5)?,r.get::<_,i64>(6)?)))?;
        for entry in entries {
            let (id,index,name,series,map_index,map_name,alternate)=entry?;
            uses.entry(id).or_default().push(json!({"map":crate::stages::map_key(&series,map_index),
                "index":index,"name":name,"mapName":map_name,"series":series,"alternate":alternate!=0}));
        }
        let effects=assets.query_map(["Data/bg%.json"],|r|r.get::<_,String>(0))?
            .collect::<rusqlite::Result<BTreeSet<_>>>()?;
        let mut seen=BTreeSet::new();
        stage_media::numeric_rows(&table)?.into_iter().filter_map(|(_,fields)| {
            if fields.len()<15 { return None; }
            let id=fields[0]?;
            if id<0 || !seen.insert(id) { return None; }
            let image=fields.get(15).copied().flatten().filter(|v|*v>=0).unwrap_or(id);
            let path=format!("Image/bg{image:03}.png");
            let parts=if paths.contains(&path) {vec![json!({"id":"raw","label":"背景の元画像","path":path})]} else {vec![]};
            Some(json!({"id":id,"name":format!("ステージ背景 {id:03}"),"reference":(image!=id).then_some(image),
                "overlay":fields.len()>=20 || matches!(id,13|15|19|46|47|71|72|73|156|167|168),
                "hasTop":fields[14]==Some(1),"sceneSource":effects.contains(&format!("Data/bg{id:03}.json")),"parts":parts,"uses":uses.remove(&id).unwrap_or_default()}))
        }).collect::<Vec<_>>()
    };
    Ok(json!({"schemaVersion":1,"region":region,"gameVersion":version,"buildId":build,
        "revision":revision,"kind":kind,"rows":rows}))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn map_parts_and_headers_match_audited_conventions() {
        assert_eq!(map_part("Map/map039_00.png"),Some((39,"00")));
        assert!(map_part("Other/map039_00.png").is_none());
        assert!(map_part("Map/map039_0.png").is_none());
        assert_eq!(map_header_id("\u{feff}39,247,-1,-1,-1,\n0,"),Some(39));
        assert_eq!(map_header_id("4,-1,-1,1,1,1600, //マップ番号 0～16\n0,"),Some(4));
        assert!(map_header_id("40,247,-1,\n0,").is_none());
        assert!(map_header_id("21, //アイテム報酬型ステージ設定\n3").is_none());
    }
    #[test]
    fn read_installed_backgrounds_and_versioned_references() -> Result<()> {
        let connection = rusqlite::Connection::open_in_memory()?;
        connection.execute_batch("
          CREATE TABLE metadata(key TEXT, value TEXT);
          INSERT INTO metadata VALUES ('version','16.1.1'),('build_id','installed-build'),('revision','installed-revision');
          CREATE TABLE source_file(path TEXT,original_path TEXT,source_kind TEXT,sha256 TEXT,bytes BLOB);
          CREATE TABLE asset_reference(path TEXT);
          INSERT INTO asset_reference VALUES ('Map/map039_00.png'),('Map/map045_00.png'),('Map/map045_01.png'),('Image/bg311.png');
          CREATE TABLE stage_map(id INTEGER,region TEXT,series TEXT,map_index INTEGER,name TEXT,source_path TEXT);
          INSERT INTO stage_map VALUES(1,'jp','ND',0,'Fixture map','Data/MapStageDataND_000.csv'),
            (2,'jp','V',12,'Fixture aliased map','Data/MapStageDataV_012.csv'),
            (3,'jp','EX',1,'Fixture reward only','Data/MapStageDataRE_001.csv');
          CREATE TABLE stage(map_id INTEGER,region TEXT,stage_index INTEGER,name TEXT,background INTEGER);
          INSERT INTO stage VALUES (1,'jp',0,'Fixture stage',310);
          CREATE TABLE stage_definition(region TEXT,path TEXT,background INTEGER);
          INSERT INTO stage_definition VALUES ('jp','primary',310),('jp','alternate',312);
          CREATE TABLE stage_variant(region TEXT,map_id INTEGER,stage_index INTEGER,definition_path TEXT);
          INSERT INTO stage_variant VALUES('jp',1,0,'primary'),('jp',1,0,'alternate'),('jp',1,0,'alternate');
          INSERT INTO asset_reference VALUES ('Data/bg310.json');
        ")?;
        for (key, raw) in [
            ("Data/MapStageDataND_000.csv","39,247,-1,-1,-1,\n0,"),
            ("Data/MapStageDataV_012.csv","47,-1,-1,-1,-1,\n0,"),
            ("Data/MapStageDataRE_001.csv","39,-1,-1,-1,-1,\n0,"),
            ("Data/MapData_Image.tsv","MapID\t画像番号\t1:MapPNG\t1:配置x\t1:配置y\t1:使用imgcutID\n39\t-1\t0\t0\t0\t0\n47\t45\t0\t10\t20\t0\t1\t90\t20\t0"),
            ("ImageData/map045_00.imgcut","[imgcut]\n0\nmap045_00.png\n1\n2,2,80,80"),
            ("ImageData/map045_01.imgcut","[imgcut]\n0\nmap045_01.png\n1\n2,2,80,80"),
            ("ImageData/map039_00.imgcut","[imgcut]\n0\nmap039_00.png\n1\n1,1,1198,1198"),
            ("Data/bg.csv","310,0,0,0,0,0,0,0,0,0,0,0,0,0,1,311\n312,0,0,0,0,0,0,0,0,0,0,0,0,0,0,312"),
        ] {
            connection.execute("INSERT INTO source_file VALUES(?1,?1,'fixture',?2,?3)",
                rusqlite::params![key,crate::source::hash(raw.as_bytes()),raw.as_bytes()])?;
        }
        let db=Database{connection};
        let map=catalog(&db,Path::new("."),"jp","map")?;
        assert_eq!(map["gameVersion"],"16.1.1");
        assert_eq!(map["rows"][0]["layout"]["height"],1198);
        assert_eq!(map["rows"][0]["uses"][0]["map"],"ND000");
        assert_eq!(map["rows"][0]["uses"].as_array().unwrap().len(),1);
        assert_eq!(map["rows"][2]["id"],47);
        assert_eq!(map["rows"][2]["parts"][1]["path"],"Map/map045_01.png");
        assert_eq!(map["rows"][2]["layout"]["width"],160);
        assert_eq!(map["rows"][2]["layout"]["layers"][1]["x"],80);
        assert_eq!(map["rows"][2]["uses"][0]["map"],"V012");
        let stage=catalog(&db,Path::new("."),"jp","stage")?;
        assert_eq!(stage["rows"][0]["reference"],311);
        assert_eq!(stage["rows"][0]["uses"][0]["name"],"Fixture stage");
        assert_eq!(stage["rows"][0]["parts"][0]["path"],"Image/bg311.png");
        assert_eq!(stage["rows"][0]["sceneSource"],true);
        assert_eq!(stage["rows"][0]["uses"].as_array().unwrap().len(),1);
        assert_eq!(stage["rows"][0]["uses"][0]["alternate"],false);
        assert_eq!(stage["rows"][1]["parts"],json!([]));
        assert_eq!(stage["rows"][1]["uses"].as_array().unwrap().len(),1);
        assert_eq!(stage["rows"][1]["uses"][0]["alternate"],true);
        Ok(())
    }

    #[test]
    fn map_cuts_preserve_order_and_fail_on_invalid_row() {
        let raw="[imgcut]\n0\nmap039_00.png\n2\n1,1,1198,1198\n10,5,80,70";
        assert_eq!(crop_for(39,0,0,raw),Some([1,1,1198,1198]));
        assert_eq!(crop_for(39,0,1,raw),Some([10,5,80,70]));
        assert!(crop_for(39,0,2,raw).is_none());
        assert!(crop_for(40,0,0,raw).is_none());
        assert_eq!(crop_for(33,0,0,&raw.replace("map039","map023")),Some([1,1,1198,1198]));
        let placements=[Placement{sheet:0,x:1,y:-3,cut:1},Placement{sheet:0,x:7,y:10,cut:0}];
        let layout=map_layout(&placements,|sheet,index|crop_for(39,sheet,index,raw)).unwrap();
        assert_eq!(layout["layers"][0]["crop"],json!([10,5,80,70]));
        assert_eq!(layout["layers"][1]["y"],13);
        assert_eq!(layout["width"],1204);
        assert!(map_layout(&placements,|_,idx|if idx==1{None}else{Some([1,1,1198,1198])}).is_none());
    }
}
