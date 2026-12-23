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

// MapData coordinate rows are ordered by the zero-based map pattern.
fn map_pattern(header: &str) -> Option<usize> {
    header.trim_start_matches('\u{feff}').lines().filter(|line| !line.trim().is_empty())
        .nth(1)?.split("//").next()?.split(',').next()?.trim().parse().ok()
}
#[derive(Debug,PartialEq,Eq)]
struct CoordinatePattern {
    coordinates: Vec<(i32,i32)>,
    native_lines: bool,
    native_markers: bool,
}
fn stage_coordinate_pattern(raw: &str, pattern: usize) -> Option<CoordinatePattern> {
    let mut rows=raw.trim_start_matches('\u{feff}').lines()
        .filter_map(|line| {
            let body=line.split("//").next()?.trim().trim_end_matches(',').trim();
            (!body.is_empty()).then_some(body)
        });
    let read=|row:&str| row.split(',').map(|cell|cell.trim().parse::<i32>())
        .collect::<Result<Vec<_>,_>>().ok();
    let header=read(rows.next()?)?;
    // Original 16.1.1 FUN_008128ac: header RGB, default group lines,
    // optional default marker bit (true when absent), group override fields 1 and 2.
    if !(4..=5).contains(&header.len()) || header[..3].iter().any(|&v| !(0..=255).contains(&v)) { return None; }
    if pattern>255 { return None; }
    for p in 0..=pattern {
        let group=read(rows.next()?)?;
        if !(1..=3).contains(&group.len()) || !(1..=500).contains(&group[0]) {return None;}
        let native_lines=group.get(1).copied().unwrap_or(header[3])!=0;
        let native_markers=group.get(2).copied().or_else(||header.get(4).copied()).unwrap_or(1)!=0;
        let mut coordinates=Vec::with_capacity(group[0] as usize);
        for _ in 0..group[0] {
            let fields=read(rows.next()?)?;
            if fields.len()<2 { return None; }
            coordinates.push((fields[0],fields[1]));
        }
        if p==pattern { return Some(CoordinatePattern{coordinates,native_lines,native_markers}); }
    }
    None
}
fn stage_connection_edges(id:u16, shown:&BTreeSet<i64>, native_lines:bool)->Vec<[i64;2]> {
    if !native_lines {return Vec::new();}
    // FUN_007e2848 draws adjacent i→i+1, and Demon map30 excludes i>=46.
    // Catalog deliberately shows all eligible stages, not player-specific unlocked progression.
    shown.iter().copied().filter(|&i| (id!=30||i<46)&&shown.contains(&(i+1)))
        .map(|i|[i,i+1]).collect()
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
        .then_some(json!({"width":width,"height":height,"layers":layers,"originX":min_x,"originY":min_y}))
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
        let mut patterns=BTreeMap::<u16,Vec<(i64,String,usize)>>::new();
        let mut maps=conn.prepare_cached(
            "SELECT m.series,m.map_index,m.name,substr(CAST(f.bytes AS TEXT),1,2048),m.id
             FROM stage_map m JOIN source_file f ON f.path=m.source_path
             WHERE m.region=?1 AND m.series <> 'EX' AND m.source_path LIKE 'Data/MapStageData%.csv' ORDER BY m.id")?;
        let input=maps.query_map([region],|r| Ok((r.get::<_,String>(0)?,r.get::<_,i64>(1)?,r.get::<_,String>(2)?,r.get::<_,String>(3)?,r.get::<_,i64>(4)?)))?;
        for entry in input {
            let (series,index,name,source,map_id)=entry?;
            let key=crate::stages::map_key(&series,index);
            if let Some(id)=map_header_id(&source) {
                uses.entry(id).or_default().push(json!({"map":key,"name":name,"series":series}));
                if let Some(pattern)=map_pattern(&source) { patterns.entry(id).or_default().push((map_id,key,pattern)); }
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
        let mut marker_rows=BTreeMap::<u16,BTreeMap<String,Value>>::new();
        let mut names=conn.prepare_cached("SELECT stage_index,name FROM stage WHERE region=?1 AND map_id=?2 ORDER BY stage_index")?;
        for (id, maps) in patterns {
            if version.as_str()!="16.1.1" && !(version.as_str()=="16.0.3"&&id==39) {continue;}
            let Some(layout)=resolved.get(&id) else {continue;};
            let (Some(ox),Some(oy),Some(w),Some(h))=(layout["originX"].as_i64(),layout["originY"].as_i64(),layout["width"].as_i64(),layout["height"].as_i64()) else {continue;};
            let Some(raw)=load_local(&format!("Data/MapData_{id:03}.csv")) else {continue;};
            for (map_id,key,pattern) in maps {
                let Some(parsed)=stage_coordinate_pattern(&raw,pattern) else {continue;};
                let coords=parsed.coordinates;
                let stage_names=names.query_map(rusqlite::params![region,map_id],|r|Ok((r.get::<_,i64>(0)?,r.get::<_,String>(1)?)))?
                    .collect::<rusqlite::Result<Vec<_>>>()?;
                if stage_names.len()!=coords.len() || stage_names.iter().enumerate().any(|(i,(idx,name))|*idx!=i as i64 || name.trim().is_empty()) {continue;}
                let expected_count=coords.len();let mut points=Vec::new();let mut shown=BTreeSet::new();
                for ((x,y),(index,name)) in coords.into_iter().zip(stage_names) {
                    if x==0&&y==0 {continue;}
                    let (x,y)=(i64::from(x)-ox,i64::from(y)-oy);
                    if x<0||y<0||x>=w||y>=h {continue;}
                    shown.insert(index);points.push(json!({"index":index,"x":x,"y":y,"name":name}));
                }
                let lines=stage_connection_edges(id,&shown,parsed.native_lines);
                if points.len()==expected_count&&!points.is_empty(){marker_rows.entry(id).or_default().insert(key,json!({"points":points,"lines":lines,"nativeMarkers":parsed.native_markers,"nativeLines":parsed.native_lines}));}
            }
        }
        parts.into_iter().map(|(id,parts)| {
            json!({"id":id,"name":format!("マップ背景 {id:03}"),"parts":parts,"layout":resolved.remove(&id),
                "uses":uses.remove(&id).unwrap_or_default(),"usesScope":"catalog","stageMarkers":marker_rows.remove(&id).unwrap_or_default()})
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
    // Only identify original local chapter image references. JS consumes them only at
    // the audited exact source pin, and does not mix archives or invent map geometry.
    let mut legacy_chapter_parts=Vec::new();
    if kind=="map" && region=="jp" {
        let mut q=conn.prepare_cached("SELECT path FROM asset_reference WHERE path=?1 UNION SELECT path FROM source_file WHERE path=?1")?;
        for path in ["Image/img018.png","Image/img019_ja.png","Image/img030.png",
            "Image/img018_w.png","Image/img019_w.png","Image/img030_w.png",
            "Image/img018_space.png","Image/img019_space.png","Image/img030_space.png"] {
            if q.exists([path])? { legacy_chapter_parts.push(path); }
        }
    }
    Ok(json!({"schemaVersion":1,"region":region,"gameVersion":version,"buildId":build,
        "revision":revision,"kind":kind,"rows":rows,"legacyChapterParts":legacy_chapter_parts}))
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
            ("Data/MapData_039.csv","20,20,21,1, // RGB・点線\n1\n640,580"),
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
        assert_eq!(map["rows"][0]["stageMarkers"]["ND000"]["points"],json!([{"index":0,"x":640,"y":580,"name":"Fixture stage"}]));
        assert_eq!(map["rows"][0]["stageMarkers"]["ND000"]["lines"],json!([]));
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
    fn original_coordinate_flags_and_adjacency() {
        let ordinary="76,93,85,1,\n3,\n10,20\n30,40\n50,60";
        let p=stage_coordinate_pattern(ordinary,0).unwrap();
        assert!(p.native_lines&&p.native_markers);
        assert_eq!(p.coordinates,vec![(10,20),(30,40),(50,60)]);
        let shown=BTreeSet::from([0,1,2]);
        assert_eq!(stage_connection_edges(4,&shown,p.native_lines),vec![[0,1],[1,2]]);
        let disabled="76,93,85,0,\n2\n10,20\n30,40";
        let p=stage_coordinate_pattern(disabled,0).unwrap();
        assert!(!p.native_lines&&p.native_markers);
        assert!(stage_connection_edges(0,&shown,p.native_lines).is_empty());
        let overridden="0,0,0,0\n2,1,0\n10,20\n30,40\n1,0,1\n88,99";
        let p=stage_coordinate_pattern(overridden,0).unwrap();
        assert!(p.native_lines&&!p.native_markers);
        let q=stage_coordinate_pattern(overridden,1).unwrap();
        assert!(!q.native_lines&&q.native_markers);
        assert_eq!(stage_connection_edges(30,&BTreeSet::from([45,46,47,48]),true),vec![[45,46]]);
        assert!(stage_connection_edges(4,&BTreeSet::from([0,2]),true).is_empty());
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
