import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {DatabaseSync,backup} from 'node:sqlite';
export const uid=()=>crypto.randomUUID(), now=()=>new Date().toISOString();
const TABLES=new Set(['products','product_evidence','cases','bom_items','checks','feedback_events','policies','files','candidate_runs']);
export class Store{
 constructor(folder){this.folder=path.resolve(folder);fs.mkdirSync(this.folder,{recursive:true});this.file=path.join(this.folder,'selector.sqlite3');this.db=new DatabaseSync(this.file);this.db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');const version=this.db.prepare('PRAGMA user_version').get().user_version;if(version>1)throw new Error('数据库版本高于当前程序，请使用相应版本。');for(const table of TABLES)this.db.exec(`CREATE TABLE IF NOT EXISTS ${table}(id TEXT PRIMARY KEY, owner_id TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, payload TEXT NOT NULL CHECK(json_valid(payload))); CREATE INDEX IF NOT EXISTS idx_${table}_owner ON ${table}(owner_id);`);this.db.exec('PRAGMA user_version=1;');}
 table(name){if(!TABLES.has(name))throw new Error('Unknown table');return name;}
 all(table,owner){const sql=`SELECT payload FROM ${this.table(table)}`+(owner===undefined?'':' WHERE owner_id=?')+' ORDER BY created_at DESC, rowid DESC';return this.db.prepare(sql).all(...(owner===undefined?[]:[owner])).map(r=>JSON.parse(r.payload));}
 get(table,id){const row=this.db.prepare(`SELECT payload FROM ${this.table(table)} WHERE id=?`).get(id);return row?JSON.parse(row.payload):null;}
 save(table,record,owner){const previous=record.id?this.get(table,record.id):null;const time=now();const value={...record,id:record.id||uid(),created_at:previous?.created_at||record.created_at||time,updated_at:time};this.db.prepare(`INSERT INTO ${this.table(table)}(id,owner_id,created_at,updated_at,payload) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET owner_id=excluded.owner_id,updated_at=excluded.updated_at,payload=excluded.payload`).run(value.id,owner??value.case_id??value.product_id??null,value.created_at,value.updated_at,JSON.stringify(value));return value;}
 append(table,record,owner){if(record.id&&this.get(table,record.id))throw new Error('Append-only record already exists');return this.save(table,record,owner);}
 transaction(fn){this.db.exec('BEGIN IMMEDIATE');try{const result=fn();this.db.exec('COMMIT');return result;}catch(error){this.db.exec('ROLLBACK');throw error;}}
 removeOwned(table,owner){if(!['bom_items','checks'].includes(table))throw new Error('Historical records cannot be removed');this.db.prepare(`DELETE FROM ${table} WHERE owner_id=?`).run(owner);}
 case(id){const c=this.get('cases',id);if(!c)return null;const runs=this.all('candidate_runs',id);return {...c,original_bom_items:c.original_import_items||[],bom_items:this.all('bom_items',id).sort((a,b)=>(a.position??0)-(b.position??0)),checks:this.all('checks',id),candidate_run:runs[0]?.result||null,selected_candidate_run:c.selected_candidate_run_id?this.get('candidate_runs',c.selected_candidate_run_id)?.result||null:null,candidate_run_stale:!!runs[0]&&(JSON.stringify(runs[0].requirements_snapshot)!==JSON.stringify(c.requirements)||!!c.bom_edited_at&&c.bom_edited_at>=runs[0].created_at),candidate_runs:runs.map(r=>({id:r.id,created_at:r.created_at,algorithm_version:r.result.algorithm_version,catalog_version:r.result.catalog_version})),feedback_events:this.all('feedback_events',id)};}
 async snapshot(){const folder=path.join(this.folder,'backups');fs.mkdirSync(folder,{recursive:true});const file=path.join(folder,'selector-'+now().replace(/[:.]/g,'-')+'-'+uid().slice(0,8)+'.sqlite3');await backup(this.db,file);return file;}
 close(){this.db.close();}
}
