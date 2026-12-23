const page=__PAGE__
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; img-src blob: data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'"}
const send=(data,status=200)=>Response.json(data,{headers,status})
const fail=(error,status=400)=>send({error},status)
export default {async fetch(req,env){
 const url=new URL(req.url)
 if(url.pathname!='/pair')return new Response(page,{headers:{...headers,'Content-Type':'text/html;charset=utf-8'}})
 if(req.method!=='POST'||req.headers.get('content-type')!=='application/json'||req.headers.get('sec-fetch-site')==='cross-site')return fail('Invalid request.')
 try{
 if(Number(req.headers.get('content-length'))>410000)return fail('Message too large.')
 const raw=await req.text()
 if(raw.length>410000)return fail('Message too large.')
 let {op,token,code,sdp,key,ready,relay,seq,data,ack}=JSON.parse(raw)
 if(!/^[a-f0-9]{32}$/.test(token))return fail('Invalid session.')
 const db=env.DB,now=Date.now()
 const query=(sql,...args)=>db.prepare(sql).bind(...args)
 if(['create','offer'].includes(op)&&!/^B[A-Za-z0-9+/]{86}=$/.test(key))return fail('Refresh both devices to update PasteHere.')
 if(op==='create'){
 const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
 code=Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>alphabet[n%32]).join('')
 await query('DELETE FROM exchange WHERE expires<=?',now).run()
 await query('DELETE FROM sessions WHERE expires<=?',now).run()
 await query('INSERT INTO exchange(code,owner,ownerKey,expires) VALUES(?,?,?,?)',code,token,key,now+600000).run()
 return send({code})
 }
 if(!/^[A-Z2-9]{8}$/.test(code))return fail('Enter the eight characters on your other device.')
 const find=()=>query('SELECT owner,peer,offer,answer,ownerKey,peerKey,mode,readyA,readyB FROM exchange WHERE code=? AND expires>?',code,now).first()
 let r=await find()
 if(!r)return fail('Pairing expired or disconnected. Start a new session.',404)
 if(['offer','answer'].includes(op)&&sdp!=='relay'&&!(typeof sdp==='string'&&sdp.length<24000&&sdp.startsWith('v=0')&&sdp.includes('m=application')))return fail('Invalid connection details.')
 if(op==='offer'){
 if(token===r.owner)return fail('Use a different device.')
 await query('UPDATE exchange SET peer=?,offer=?,peerKey=? WHERE code=? AND peer IS NULL',token,sdp,key,code).run()
 r=await find()
 if(r?.peer!==token)return fail('This code is already in use. Refresh the other device.',409)
 return send({key:r.ownerKey})
 }
 if(!r||token!==r.owner&&token!==r.peer)return fail('Session not available.',403)
 const owner=token===r.owner,me=owner?'A':'B',other=owner?'B':'A'
 if(op==='remove'){
 await query('DELETE FROM exchange WHERE code=? AND (owner=? OR peer=?)',code,token,token).run()
 return send({ok:true})
 }
 if(op==='answer'&&owner&&r.peer){
 await query("UPDATE exchange SET answer=?,expires=?,mode=? WHERE code=? AND answer IS NULL",sdp,now+1800000,sdp==='relay'?'relay':'pending',code).run()
 return send({ok:true})
 }
 if(op==='poll')return send(owner?{offer:r.offer,key:r.peerKey}:{answer:r.answer})
 if(!r.answer)return fail('Pairing has not been approved.',403)
 if(op==='route'){
 if(r.mode==='pending'){
 if(relay===true)await query("UPDATE exchange SET mode='relay' WHERE code=? AND mode='pending'",code).run()
 else if(ready===true)await query("UPDATE exchange SET ready"+me+"=1,mode=CASE WHEN ready"+other+"=1 THEN 'direct' ELSE mode END WHERE code=? AND mode='pending'",code).run()
 r=await find()
 }
 return send({mode:r.mode})
 }
 if(op==='sync'&&r.mode==='relay'){
 // One unacknowledged encrypted frame per direction. Retries are idempotent.
 if(!Number.isSafeInteger(ack)||ack<0)return fail('Invalid receipt.')
 if(ack>0)await query('UPDATE exchange SET data'+other+'=NULL WHERE code=? AND seq'+other+'=? AND data'+other+' IS NOT NULL',code,ack).run()
 if(data!=null){
 if(!Number.isSafeInteger(seq)||seq<1||typeof data!=='string'||data.length>400000||!/^[A-Za-z0-9+/]+=*$/.test(data))return fail('Invalid packet.')
 await query('UPDATE exchange SET seq'+me+'=?,data'+me+'=? WHERE code=? AND seq'+me+'=? AND data'+me+' IS NULL',seq,data,code,seq-1).run()
 }
 const result=await query('SELECT seq'+other+' AS seq,data'+other+' AS data,seq'+me+' AS sent FROM exchange WHERE code=?',code).first()
 if(!result)return fail('Session ended.',404)
 return send(result)
 }
 return fail('Invalid action.')
 }catch{return fail('The transfer service is temporarily unavailable.',503)}
}}
