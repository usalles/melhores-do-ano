const express=require('express'),{Pool}=require('pg'),jwt=require('jsonwebtoken'),cp=require('cookie-parser'),crypto=require('crypto'),path=require('path');
const SECRET=process.env.SESSION_SECRET;
const admins=[1,2,3].map(n=>({e:(process.env['ADMIN'+n+'_EMAIL']||'').trim().toLowerCase(),p:process.env['ADMIN'+n+'_PASSWORD']||''})).filter(a=>a.e&&a.p);
if(!SECRET||!process.env.DATABASE_URL||!admins.length){console.error('Defina DATABASE_URL, SESSION_SECRET e ADMIN1_EMAIL/ADMIN1_PASSWORD (veja o README).');process.exit(1)}
const pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.PGSSL==='off'?false:{rejectUnauthorized:false}});
const q=(s,p)=>pool.query(s,p).then(r=>r.rows);
const h=f=>(req,res)=>f(req,res).catch(e=>{console.error(e);res.status(500).json({erro:'Erro interno'})});
const hash=s=>crypto.createHash('sha256').update(String(s)).digest();
const eq=(a,b)=>crypto.timingSafeEqual(hash(a),hash(b));
const norm=s=>String(s||'').trim().toUpperCase();
const app=express();app.set('trust proxy',1);app.use(express.json({limit:'100kb'}));app.use(cp());
app.use((req,res,next)=>{res.set('X-Content-Type-Options','nosniff');next()});
const st=async()=>{const o={};(await q('select * from settings')).forEach(x=>o[x.key]=x.value==='true');return o};
const catalog=async()=>{const c=await q('select * from categories order by pos,id'),n=await q('select * from nominees order by id');return c.map(c=>({id:c.id,name:c.name,nominees:n.filter(x=>x.category_id===c.id).map(x=>({id:x.id,name:x.name,img:x.image_id?'/img/'+x.image_id:null}))}))};
// ---------- público ----------
app.get('/api/public',h(async(req,res)=>{const s=await st();res.json({open:s.open,categories:s.open?await catalog():[]})}));
app.get('/img/:id',h(async(req,res)=>{const r=await q('select mime,data from images where id=$1',[+req.params.id||0]);if(!r[0])return res.sendStatus(404);res.set({'Content-Type':r[0].mime,'Cache-Control':'public,max-age=31536000,immutable'}).send(r[0].data)}));
app.post('/api/check',h(async(req,res)=>{const r=await q('select used_at from codes where code=$1',[norm(req.body.code)]);res.json({ok:!!r[0]&&!r[0].used_at,used:!!(r[0]&&r[0].used_at)})}));
app.post('/api/vote',h(async(req,res)=>{
 if(!(await st()).open)return res.status(403).json({erro:'A votação está encerrada.'});
 const code=norm(req.body.code),a=req.body.answers||{},c=await pool.connect();
 try{await c.query('begin');
  const u=await c.query('update codes set used_at=now() where code=$1 and used_at is null returning code',[code]);
  if(!u.rowCount){await c.query('rollback');return res.status(400).json({erro:'Código inválido ou já usado.'})}
  const valid=new Set((await c.query('select id,category_id from nominees')).rows.map(r=>r.category_id+':'+r.id));
  for(const[cat,nom]of Object.entries(a))if(valid.has(cat+':'+nom))await c.query('insert into votes values($1,$2,$3)',[code,+cat,+nom]);
  await c.query('commit');res.json({ok:true});
 }catch(e){await c.query('rollback');throw e}finally{c.release()}}));
// ---------- login das administradoras ----------
const tries=new Map();
app.post('/api/login',h(async(req,res)=>{
 const t=tries.get(req.ip)||{n:0,t:Date.now()};if(Date.now()-t.t>9e5){t.n=0;t.t=Date.now()}
 if(t.n>=10)return res.status(429).json({erro:'Muitas tentativas. Aguarde alguns minutos.'});
 const e=String(req.body.email||'').trim().toLowerCase(),p=String(req.body.password||'');
 let ok=false;for(const a of admins)if(eq(a.e,e)&eq(a.p,p))ok=true;
 if(!ok){t.n++;tries.set(req.ip,t);return res.status(401).json({erro:'E-mail ou senha incorretos.'})}
 res.cookie('t',jwt.sign({e},SECRET,{expiresIn:'12h'}),{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',maxAge:432e5});res.json({ok:true})}));
app.post('/api/logout',(req,res)=>res.clearCookie('t').json({ok:true}));
const adm=(req,res,next)=>{try{req.admin=jwt.verify(req.cookies.t,SECRET);next()}catch{res.status(401).json({erro:'Faça login.'})}};
app.get('/api/me',adm,(req,res)=>res.json({email:req.admin.e}));
// ---------- administração ----------
app.get('/api/admin/data',adm,h(async(req,res)=>res.json({categories:await catalog(),settings:await st()})));
app.post('/api/admin/categories',adm,h(async(req,res)=>{await q('insert into categories(name) values($1)',[String(req.body.name||'Nova categoria').slice(0,120)]);res.json({ok:true})}));
app.put('/api/admin/categories/:id',adm,h(async(req,res)=>{await q('update categories set name=$1 where id=$2',[String(req.body.name).slice(0,120),+req.params.id]);res.json({ok:true})}));
app.delete('/api/admin/categories/:id',adm,h(async(req,res)=>{await q('delete from categories where id=$1',[+req.params.id]);res.json({ok:true})}));
app.post('/api/admin/nominees',adm,h(async(req,res)=>{await q('insert into nominees(category_id,name) values($1,$2)',[+req.body.category_id,String(req.body.name||'Indicado').slice(0,120)]);res.json({ok:true})}));
app.put('/api/admin/nominees/:id',adm,h(async(req,res)=>{await q('update nominees set name=$1 where id=$2',[String(req.body.name).slice(0,120),+req.params.id]);res.json({ok:true})}));
app.delete('/api/admin/nominees/:id',adm,h(async(req,res)=>{await q('delete from nominees where id=$1',[+req.params.id]);res.json({ok:true})}));
app.post('/api/admin/nominees/:id/image',adm,express.raw({type:'image/*',limit:'4mb'}),h(async(req,res)=>{
 const m=req.headers['content-type'];if(!/^image\/(png|jpeg|webp|gif)$/.test(m)||!Buffer.isBuffer(req.body)||!req.body.length)return res.status(400).json({erro:'Imagem inválida'});
 const old=(await q('select image_id from nominees where id=$1',[+req.params.id]))[0];if(!old)return res.sendStatus(404);
 const img=(await q('insert into images(mime,data) values($1,$2) returning id',[m,req.body]))[0].id;
 await q('update nominees set image_id=$1 where id=$2',[img,+req.params.id]);if(old.image_id)await q('delete from images where id=$1',[old.image_id]);res.json({ok:true})}));
app.put('/api/admin/settings',adm,h(async(req,res)=>{for(const k of['open','hide'])if(k in req.body)await q('insert into settings values($1,$2) on conflict(key) do update set value=$2',[k,String(!!req.body[k])]);res.json({ok:true})}));
const AL='ABCDEFGHJKLMNPQRSTUVWXYZ23456789',gen=()=>Array.from(crypto.randomBytes(8),b=>AL[b%AL.length]).join('');
app.get('/api/admin/codes',adm,h(async(req,res)=>res.json(await q('select code,label,used_at from codes order by label,code'))));
app.post('/api/admin/codes',adm,h(async(req,res)=>{for(const l of(req.body.labels||[]).slice(0,500))await q('insert into codes(code,label) values($1,$2)',[gen(),String(l).slice(0,80)]);res.json({ok:true})}));
app.delete('/api/admin/codes/:code',adm,h(async(req,res)=>{await q('delete from codes where code=$1',[norm(req.params.code)]);res.json({ok:true})}));
app.get('/api/admin/results',adm,h(async(req,res)=>{
 const s=await st(),total=(await q('select count(*)::int n from codes where used_at is not null'))[0].n;
 if(s.hide&&s.open&&req.query.force!=='1')return res.json({hidden:true,total});
 const cats=await catalog(),v=await q('select nominee_id,count(*)::int n from votes group by 1');
 res.json({total,cats:cats.map(c=>{const rows=c.nominees.map(n=>({...n,n:(v.find(x=>x.nominee_id===n.id)||{}).n||0})).sort((a,b)=>b.n-a.n),t=rows.reduce((s,x)=>s+x.n,0),top=rows[0]&&rows[0].n;
  return{id:c.id,name:c.name,total:t,tie:t>0&&rows.filter(x=>x.n===top).length>1,rows:rows.map(x=>({...x,pct:t?Math.round(x.n/t*100):0}))}})})}));
app.get('/admin',(req,res)=>res.sendFile(path.join(__dirname,'public','admin.html')));
app.use(express.static(path.join(__dirname,'public')));
(async()=>{await pool.query(`create table if not exists images(id serial primary key,mime text,data bytea);
create table if not exists categories(id serial primary key,name text not null,pos serial);
create table if not exists nominees(id serial primary key,category_id int references categories on delete cascade,name text not null,image_id int);
create table if not exists codes(code text primary key,label text,used_at timestamptz);
create table if not exists votes(code text references codes on delete cascade,category_id int references categories on delete cascade,nominee_id int references nominees on delete cascade,primary key(code,category_id));
create table if not exists settings(key text primary key,value text);
insert into settings values('open','true'),('hide','true') on conflict do nothing;`);
 app.listen(process.env.PORT||3000,()=>console.log('No ar'))})().catch(e=>{console.error(e);process.exit(1)});
