import {test,before,after} from 'node:test';
import assert from 'node:assert/strict';
import {makeServer} from '../server.mjs';
import {pageCount} from '../public/app.js';
let s,url;
before(async()=>{s=makeServer(':memory:');await new Promise(r=>s.listen(0,'127.0.0.1',r));url='http://127.0.0.1:'+s.address().port;});
after(()=>new Promise(r=>s.close(r)));
async function call(path,method='GET',data,cookie,extra={}){
 const headers={...extra};if(data!==undefined)headers['Content-Type']='application/json';if(cookie)headers.Cookie=cookie;
 const r=await fetch(url+path,{method,headers,body:data===undefined?undefined:JSON.stringify(data)});return {r,d:r.headers.get('content-type')?.includes('json')&&r.status!==204?await r.json():null,c:r.headers.get('set-cookie')?.split(';')[0]};
}
test('pagination rounding and empty result',()=>{assert.equal(pageCount(0,2),1);assert.equal(pageCount(3,2),2);});
test('SPA entry and catalog filters',async()=>{assert.equal((await call('/')).r.status,200);assert.equal((await call('/api/media')).d.items.length,2);assert.equal((await call('/api/media?page=2')).d.items[0].kind,'video');assert.equal((await call('/api/media?kind=audio&q='+encodeURIComponent('ВОЛНА'))).d.total,1);assert.equal((await call('/api/media?page=-1')).r.status,400);});
test('HTTP media range and invalid range',async()=>{const {r}=await call('/media/field.mp4','GET',undefined,null,{Range:'bytes=0-31'});assert.equal(r.status,206);assert.match(r.headers.get('content-range'),/^bytes 0-31\//);assert.equal((await r.arrayBuffer()).byteLength,32);assert.equal((await call('/media/tone-a.mp3','GET',undefined,null,{Range:'bytes=99999999-'})).r.status,416);});
test('registration, sign-in, CRUD, ownership and session invalidation',async()=>{
 const credentials={email:'student@example.test',password:'VolnaTest-91'},second={email:'second@example.test',password:'VolnaTest-24'};
 assert.equal((await call('/api/playlists')).r.status,401);
 assert.equal((await call('/api/register','POST',{...credentials,password:'a'})).r.status,400);
 const reg=await call('/api/register','POST',credentials);assert.equal(reg.r.status,201);assert.equal(reg.d.user.email,credentials.email);assert.match(reg.r.headers.get('set-cookie'),/HttpOnly; SameSite=Lax/);
 assert.equal((await call('/api/register','POST',credentials)).r.status,409);
 assert.equal((await call('/api/login','POST',{...credentials,password:'incorrect123'})).r.status,401);
 const login=await call('/api/login','POST',credentials,reg.c);assert.equal(login.r.status,200);const a=login.c;
 assert.equal((await call('/api/me','GET',undefined,reg.c)).d.user,null);
 assert.equal((await call('/api/playlists','POST',{name:'не пройдёт'},a,{Origin:'https://bad.example'})).r.status,403);
 const b=(await call('/api/register','POST',second)).c;
 const created=await call('/api/playlists','POST',{name:"  Мой плейлист '  "},a);assert.equal(created.r.status,201);const p='/api/playlists/'+created.d.id;
 assert.equal((await call('/api/playlists','GET',undefined,a)).d.items.length,1);
 for(const method of ['GET','PUT','DELETE'])assert.equal((await call(p,method,method==='PUT'?{name:'Чужой',mediaIds:[]}:undefined,b)).r.status,404);
 assert.equal((await call(p,'PUT',{name:'Музыка',mediaIds:[1,1]},a)).r.status,400);
 assert.equal((await call(p,'PUT',{name:'Музыка',mediaIds:[3,1]},a)).r.status,200);
 const data=(await call(p,'GET',undefined,a)).d;assert.equal(data.name,'Музыка');assert.deepEqual(data.tracks.map(i=>i.id),[3,1]);
 assert.equal((await call(p,'DELETE',undefined,a)).r.status,204);
 assert.equal((await call(p,'GET',undefined,a)).r.status,404);
 assert.equal((await call('/api/logout','POST',{},a)).r.status,204);
 assert.equal((await call('/api/me','GET',undefined,a)).d.user,null);
});
