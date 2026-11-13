import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {createHash,randomBytes,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {readFileSync,statSync,createReadStream,mkdirSync} from 'node:fs';
import {dirname,resolve,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {pipeline} from 'node:stream/promises';
const root=dirname(fileURLToPath(import.meta.url));
const hash=t=>createHash('sha256').update(t).digest('hex');
const derive=promisify(scrypt);
const fail=(status,message)=>{throw Object.assign(new Error(message),{status});};
const ttl=604800;
export function makeServer(dbFile=process.env.DB_FILE||resolve(root,'data/volna.sqlite')){
 if(dbFile!==':memory:')mkdirSync(dirname(resolve(dbFile)),{recursive:true});
 const db=new DatabaseSync(dbFile);
 db.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000');
 const sql=f=>readFileSync(resolve(root,'db',f),'utf8');
 if(!db.prepare('PRAGMA user_version').get().user_version){db.exec('BEGIN');try{db.exec(sql('001.sql'));db.exec(sql('seed.sql'));db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}}
 const get=(q,...a)=>db.prepare(q).get(...a), all=(q,...a)=>db.prepare(q).all(...a), run=(q,...a)=>db.prepare(q).run(...a);
 const time=()=>Math.floor(Date.now()/1000);
 const token=req=>/\bvolna=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
 const owner=req=>{const t=token(req);return t&&get('SELECT users.id,email FROM users JOIN sessions ON sessions.user_id=users.id WHERE token_hash=? AND expires>?',hash(t),time());};
 const cookie=(res,t,age)=>res.setHeader('Set-Cookie',`volna=${t}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${process.env.SECURE_COOKIE==='1'?'; Secure':''}`);
 const issue=(req,res,id)=>{const raw=randomBytes(32).toString('hex'),old=token(req);if(old)run('DELETE FROM sessions WHERE token_hash=?',hash(old));run('DELETE FROM sessions WHERE expires<=?',time());run('INSERT INTO sessions VALUES(?,?,?)',hash(raw),id,time()+ttl);cookie(res,raw,ttl);};
 async function body(req){
  if(req.headers['content-type']?.split(';')[0]!=='application/json')fail(415,'Нужен JSON');
  let size=0,parts=[]; for await(const b of req){size+=b.length;if(size<=16384)parts.push(b);}
  if(size>16384)fail(413,'Слишком большой запрос');
  let x;try{x=JSON.parse(Buffer.concat(parts));}catch{fail(400,'Неверный JSON');}
  if(!x||typeof x!=='object'||Array.isArray(x))fail(400,'Нужен объект');return x;
 }
 function credentials(x){const email=typeof x.email==='string'?x.email.trim().toLowerCase():'';if(email.length>254||!/^\S+@[^\s@]+\.[^\s@]+$/.test(email)||typeof x.password!=='string'||x.password.length<8||x.password.length>128)fail(400,'Проверьте email и пароль (8–128 символов)');return [email,x.password];}
 const name=x=>{if(typeof x.name!=='string'||!x.name.trim()||x.name.trim().length>80)fail(400,'Название: от 1 до 80 символов');return x.name.trim();};
 const projection="id,title,artist,kind,'/media/'||file AS url";
 const tracks=id=>all(`SELECT m.id,m.title,m.artist,m.kind,'/media/'||m.file AS url FROM playlist_items i JOIN media m ON m.id=i.media_id WHERE i.playlist_id=? ORDER BY i.position`,id);
 const limiter=new Map();
 function limit(req){const key=req.socket.remoteAddress||'unknown',now=time();for(const [k,v] of limiter)if(v.until<=now)limiter.delete(k);const v=limiter.get(key)||{n:0,until:now+60};if(++v.n>25)fail(429,'Слишком много попыток, подождите минуту');limiter.set(key,v);}
 const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.mp3':'audio/mpeg','.mp4':'video/mp4','.svg':'image/svg+xml'};
 const server=createServer(async(req,res)=>{
  const json=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(status===204?'':JSON.stringify(data));};
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try{
   const u=new URL(req.url,'http://localhost'),p=u.pathname,m=req.method;
   if(p.startsWith('/api/')){
    if(!['GET','HEAD'].includes(m)&&req.headers.origin){const expected=process.env.PUBLIC_ORIGIN||`http${process.env.SECURE_COOKIE==='1'?'s':''}://${req.headers.host}`;if(req.headers.origin!==expected)fail(403,'Недопустимый источник запроса');}
    if(m==='GET'&&p==='/api/health')return json(200,{ok:true});
    if(m==='GET'&&p==='/api/media'){
     const q=(u.searchParams.get('q')||'').trim().slice(0,100).toLowerCase();const kind=u.searchParams.get('kind')||'all',page=Number(u.searchParams.get('page')||1);if(!['all','audio','video'].includes(kind)||!Number.isSafeInteger(page)||page<1||page>1000)fail(400,'Некорректный фильтр или страница');
     const items=all(`SELECT ${projection} FROM media WHERE (?='all' OR kind=?) ORDER BY id`,kind,kind).filter(v=>!q||(v.title+' '+v.artist).toLowerCase().includes(q));return json(200,{items:items.slice((page-1)*2,page*2),page,total:items.length,pageSize:2});
    }
    if(m==='GET'&&p==='/api/me')return json(200,{user:owner(req)||null});
    if(m==='POST'&&['/api/register','/api/login'].includes(p)){
     limit(req);const [email,pass]=credentials(await body(req));
     if(p.endsWith('/register')){
      if(get('SELECT id FROM users WHERE email=?',email))fail(409,'Этот email уже занят');
      const salt=randomBytes(16).toString('hex'),key=await derive(pass,salt,64);
      const r=run('INSERT OR IGNORE INTO users(email,pass_hash) VALUES(?,?)',email,salt+':'+key.toString('hex'));if(!r.changes)fail(409,'Этот email уже занят');issue(req,res,r.lastInsertRowid);return json(201,{user:{id:r.lastInsertRowid,email}});
     }
     const user=get('SELECT * FROM users WHERE email=?',email);
     const [salt,digest]=(user?.pass_hash||('0'.repeat(32)+':'+ '0'.repeat(128))).split(':');
     if(!timingSafeEqual(await derive(pass,salt,64),Buffer.from(digest,'hex'))||!user)fail(401,'Неверный email или пароль');
     issue(req,res,user.id);return json(200,{user:{id:user.id,email}});
    }
    if(m==='POST'&&p==='/api/logout'){await body(req);const t=token(req);if(t)run('DELETE FROM sessions WHERE token_hash=?',hash(t));cookie(res,'',0);return json(204);}
    if(p==='/api/playlists'||/^\/api\/playlists\/\d+$/.test(p)){
     const user=owner(req);if(!user)fail(401,'Войдите в аккаунт');
     if(p==='/api/playlists'){
      if(m==='GET')return json(200,{items:all('SELECT p.id,p.name,COUNT(i.media_id) AS count FROM playlists p LEFT JOIN playlist_items i ON i.playlist_id=p.id WHERE p.user_id=? GROUP BY p.id ORDER BY p.id DESC',user.id)});
      if(m==='POST'){const n=name(await body(req));const id=run('INSERT INTO playlists(user_id,name) VALUES(?,?)',user.id,n).lastInsertRowid;return json(201,{id,name:n,tracks:[]});}
     } else {
      const id=Number(p.split('/').at(-1));
      if(m==='PUT'){
       const x=await body(req),n=name(x),ids=x.mediaIds;
       if(!Array.isArray(ids)||ids.length>100||ids.some(i=>!Number.isSafeInteger(i)||!get('SELECT id FROM media WHERE id=?',i))||new Set(ids).size!==ids.length)fail(400,'Некорректный список медиа');
       db.exec('BEGIN');try{if(!run('UPDATE playlists SET name=? WHERE id=? AND user_id=?',n,id,user.id).changes)fail(404,'Плейлист не найден');run('DELETE FROM playlist_items WHERE playlist_id=?',id);ids.forEach((x,i)=>run('INSERT INTO playlist_items VALUES(?,?,?)',id,x,i));db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}return json(200,{id,name:n,tracks:tracks(id)});
      }
      if(m==='DELETE'){if(!run('DELETE FROM playlists WHERE id=? AND user_id=?',id,user.id).changes)fail(404,'Плейлист не найден');return json(204);}
      if(m==='GET'){const item=get('SELECT id,name FROM playlists WHERE id=? AND user_id=?',id,user.id);if(!item)fail(404,'Плейлист не найден');return json(200,{...item,tracks:tracks(id)});}
     }
     fail(405,'Метод не поддерживается');
    }
    fail(404,'Маршрут не найден');
   }
   if(!['GET','HEAD'].includes(m))fail(405,'Метод не поддерживается');
   const path=['/','/register','/register/','/login','/login/','/account','/account/'].includes(p)?'index.html':p.slice(1);
   if(!/^(?:index\.html|app\.js|video-window\.js|styles\.css|tokens\.css|media\/[\w.-]+\.(?:mp3|mp4)|art\/(?:mark|field|wave|signal)\.svg)$/.test(path))fail(404,'Файл не найден');
   const file=resolve(root,'public',path);let st;try{st=statSync(file);}catch{fail(404,'Файл не найден');}
   const opts={'Content-Type':mime[extname(file)],'Accept-Ranges':'bytes','Cache-Control':'no-cache'};
   let start=0,end=st.size-1,status=200;
   if(req.headers.range){const match=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);if(!match||!(match[1]||match[2])){res.writeHead(416,{'Content-Range':`bytes */${st.size}`});return res.end();}
    if(!match[1])start=Math.max(0,st.size-Number(match[2]));else{start=Number(match[1]);if(match[2])end=Math.min(end,Number(match[2]));}
    if(start>end||start>=st.size){res.writeHead(416,{'Content-Range':`bytes */${st.size}`});return res.end();}
    status=206;opts['Content-Range']=`bytes ${start}-${end}/${st.size}`;
   }
   res.writeHead(status,{...opts,'Content-Length':end-start+1});if(m==='HEAD')return res.end();await pipeline(createReadStream(file,{start,end}),res);
  }catch(e){if(res.headersSent){res.destroy();return;}if(!e.status)console.error(e);json(e.status||500,{error:e.status?e.message:'Внутренняя ошибка'});}
 });
 server.on('close',()=>db.close());return server;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const port=Number(process.env.PORT||3000),host=process.env.HOST||'127.0.0.1';if(!['127.0.0.1','::1'].includes(host))throw Error('Виток предназначен для локального loopback-запуска.');makeServer().listen(port,host,()=>console.log('Vitok :'+port));
}
