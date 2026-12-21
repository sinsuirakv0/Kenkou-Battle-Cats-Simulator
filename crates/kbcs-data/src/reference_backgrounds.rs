// 背景一覧はインストール済みの読み取り専用スナップショットに固定する。
use crate::{stage_media, store::Database};
use anyhow::{Context, Result, ensure};
use rusqlite::params;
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

const VERIFIED_HEADER_EXAMPLES: &[(&str,u16)] = &[
    ("N000",4),("N001",14),("N004",2),("N020",6),("NA000",4),("NA001",14),
    ("NA002",4),("NA010",5),("NA030",13),("NA040",5),("NA048",16),("ND000",39),
    ("ND001",40),("ND005",40),("ND010",42),("ND015",42),("ND020",48),("ND025",48),
    ("ND030",48),("S000",7),("C000",4),("T000",9),("DM000",30),("L000",36),
];

fn map_header_id(key: &str, header: &str) -> Option<u16> {
    let first = header.trim_start_matches('\u{feff}').lines().find(|s| !s.trim().is_empty())?;
    let value = first.split(',').next()?.trim().parse::<u16>().ok()?;
    // 日本語の項目名で確認できる行、または原本で照合済みのマップだけを接続する。
    (first.split_once("//").is_some_and(|(_, comment)| comment.trim_start().starts_with("マップ番号"))
        || VERIFIED_HEADER_EXAMPLES.contains(&(key,value))).then_some(value)
}

fn map_layout(path: &str, text: &str) -> Option<Value> {
    let (id, part) = map_part(path)?;
    // 単独シートかつ配置を照合した背景だけ。未確認の複数パーツは重ねない。
    if ![20,26,28,29,31,34,39,41,43,44,52,54,55].contains(&id) || part != "00" {
        return None;
    }
    let mut lines = text.trim_start_matches('\u{feff}').lines();
    if lines.next()?.trim() != "[imgcut]" || lines.nth(2)?.trim() != "1" {
        return None;
    }
    let crop: [i32;4] = lines.next()?.split(',').take(4).map(|s| s.trim().parse())
        .collect::<Result<Vec<_>,_>>().ok()?.try_into().ok()?;
    let [x,y,w,h]=crop;
    if x < 0 || y < 0 || w <= 0 || h <= 0 || w > 100_000 || h > 100_000 {
        return None;
    }
    Some(json!({"width":w,"height":h,"layers":[{"part":part,"x":0,"y":0,"width":w,"height":h,"crop":crop}]}))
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
        let mut uses=BTreeMap::<u16,Vec<Value>>::new();
        let mut maps=conn.prepare_cached(
            "SELECT m.series,m.map_index,m.name,substr(CAST(f.bytes AS TEXT),1,512)
             FROM stage_map m JOIN source_file f ON f.path=m.source_path
             WHERE m.region=?1 AND m.source_path LIKE 'Data/MapStageData%.csv' ORDER BY m.id")?;
        let input=maps.query_map([region],|r| Ok((r.get::<_,String>(0)?,r.get::<_,i64>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?)))?;
        for entry in input {
            let (series,index,name,source)=entry?;
            let key=crate::stages::map_key(&series,index);
            if let Some(id)=map_header_id(&key,&source).filter(|id|parts.contains_key(id)) {
                uses.entry(id).or_default().push(json!({"map":key,"name":name,"series":series}));
            }
        }
        parts.into_iter().map(|(id,parts)| {
            let layout=if parts.len()==1 && [20,26,28,29,31,34,39,41,43,44,52,54,55].contains(&id) {
                let image=parts[0]["path"].as_str().unwrap_or_default();
                let logical=format!("ImageData/map{id:03}_00.imgcut");
                crate::source::local_asset_at(database,root,&logical,build,revision)
                    .ok().and_then(|v| String::from_utf8(v).ok()).and_then(|text|map_layout(image,&text))
            } else { None };
            json!({"id":id,"name":format!("マップ背景 {id:03}"),"parts":parts,"layout":layout,
                "uses":uses.remove(&id),"usesScope":"partial"})
        }).collect::<Vec<_>>()
    } else {
        let table=database.stored_source("Data/bg.csv")?.context("ステージ背景定義は未収録です")?.3;
        let mut uses=BTreeMap::<i64,Vec<Value>>::new();
        let mut stages=conn.prepare_cached(
            "SELECT s.background,s.stage_index,s.name,m.series,m.map_index,m.name
             FROM stage s JOIN stage_map m ON m.region=s.region AND m.id=s.map_id
             WHERE s.region=?1 AND s.background >= 0 ORDER BY m.id,s.stage_index")?;
        let entries=stages.query_map(params![region],|r| Ok((r.get::<_,i64>(0)?,r.get::<_,i64>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?,r.get::<_,i64>(4)?,r.get::<_,String>(5)?)))?;
        for entry in entries {
            let (id,index,name,series,map_index,map_name)=entry?;
            uses.entry(id).or_default().push(json!({"map":crate::stages::map_key(&series,map_index),
                "index":index,"name":name,"mapName":map_name,"series":series}));
        }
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
                "hasTop":fields[14]==Some(1),"parts":parts,"uses":uses.remove(&id).unwrap_or_default()}))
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
        assert_eq!(map_header_id("ND000","\u{feff}39,247,-1,\n0,"),Some(39));
        assert_eq!(map_header_id("N200","4,-1, //マップ番号 0～16"),Some(4));
        assert!(map_header_id("ND000","40,247,-1,\n0,").is_none());
        assert!(map_header_id("N200","4,-1, //マップパターン 0～").is_none());
    }
    #[test]
    fn read_installed_backgrounds_and_versioned_references() -> Result<()> {
        let connection = rusqlite::Connection::open_in_memory()?;
        connection.execute_batch("
          CREATE TABLE metadata(key TEXT, value TEXT);
          INSERT INTO metadata VALUES ('version','16.1.1'),('build_id','installed-build'),('revision','installed-revision');
          CREATE TABLE source_file(path TEXT,original_path TEXT,source_kind TEXT,sha256 TEXT,bytes BLOB);
          CREATE TABLE asset_reference(path TEXT);
          INSERT INTO asset_reference VALUES ('Map/map039_00.png'),('Image/bg311.png');
          CREATE TABLE stage_map(id INTEGER,region TEXT,series TEXT,map_index INTEGER,name TEXT,source_path TEXT);
          INSERT INTO stage_map VALUES(1,'jp','ND',0,'Fixture map','Data/MapStageDataND_000.csv');
          CREATE TABLE stage(map_id INTEGER,region TEXT,stage_index INTEGER,name TEXT,background INTEGER);
          INSERT INTO stage VALUES (1,'jp',0,'Fixture stage',310);
        ")?;
        for (key, raw) in [
            ("Data/MapStageDataND_000.csv","39,247,-1,-1,-1,\n0,"),
            ("ImageData/map039_00.imgcut","[imgcut]\n0\nmap039_00.png\n1\n1,1,1198,1198"),
            ("Data/bg.csv","310,0,0,0,0,0,0,0,0,0,0,0,0,0,1,311\n312,0,0,0,0,0,0,0,0,0,0,0,0,0,0,312"),
        ] {
            connection.execute("INSERT INTO source_file VALUES(?1,?1,'fixture',?2,?3)",
                params![key,crate::source::hash(raw.as_bytes()),raw.as_bytes()])?;
        }
        let db=Database{connection};
        let map=catalog(&db,Path::new("."),"jp","map")?;
        assert_eq!(map["gameVersion"],"16.1.1");
        assert_eq!(map["rows"][0]["layout"]["height"],1198);
        assert_eq!(map["rows"][0]["uses"][0]["map"],"ND000");
        let stage=catalog(&db,Path::new("."),"jp","stage")?;
        assert_eq!(stage["rows"][0]["reference"],311);
        assert_eq!(stage["rows"][0]["uses"][0]["name"],"Fixture stage");
        assert_eq!(stage["rows"][0]["parts"][0]["path"],"Image/bg311.png");
        assert_eq!(stage["rows"][1]["parts"],json!([]));
        Ok(())
    }
    #[test]
    fn only_confirmed_single_cut_is_composed() {
        let raw="[imgcut]\n0\nmap039_00.png\n1\n1,1,1198,1198";
        assert_eq!(map_layout("Map/map039_00.png",raw).unwrap()["height"],1198);
        assert!(map_layout("Map/map038_00.png",raw).is_none());
        assert!(map_layout("Map/map039_01.png",raw).is_none());
        assert!(map_layout("Map/map039_00.png",&raw.replace("\n1\n","\n2\n")).is_none());
    }
}
