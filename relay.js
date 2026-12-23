// Browser-only ephemeral keys. The service exchanges public keys and ciphertext.
const encoder=new TextEncoder(), decoder=new TextDecoder()
function encode64(bytes){
 let raw=''
 for(let i=0;i<bytes.length;i+=16384)raw+=String.fromCharCode(...bytes.subarray(i,i+16384))
 return btoa(raw)
}
const decode64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
let confirmed=false,keyPair,publicKey,transferKey,directReady=false,directFailed=false,relaying=false
async function initialize(){
 keyPair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},false,['deriveKey'])
 publicKey=encode64(new Uint8Array(await crypto.subtle.exportKey('raw',keyPair.publicKey)))
}
async function exchange(remote){
 const other=await crypto.subtle.importKey('raw',decode64(remote),{name:'ECDH',namedCurve:'P-256'},false,[])
 transferKey=await crypto.subtle.deriveKey({name:'ECDH',public:other},keyPair.privateKey,{name:'AES-GCM',length:256},false,['encrypt','decrypt'])
 const ordered=host?publicKey+remote:remote+publicKey
 const digest=await crypto.subtle.digest('SHA-256',encoder.encode(code+ordered))
 return String(new DataView(digest).getUint32(0)%10000).padStart(4,'0')
}
async function seal(value,seq){
 const iv=crypto.getRandomValues(new Uint8Array(12))
 const isText=typeof value==='string'
 const bytes=isText?encoder.encode(value):new Uint8Array(value)
 const body=new Uint8Array(1+bytes.length)
 body[0]=isText?1:0;body.set(bytes,1)
 const additionalData=encoder.encode([code,host,seq].join('/'))
 const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData},transferKey,body)
 const result=new Uint8Array(12+cipher.byteLength)
 result.set(iv);result.set(new Uint8Array(cipher),12)
 return encode64(result)
}
async function unseal(value,seq){
 const data=decode64(value),additionalData=encoder.encode([code,!host,seq].join('/'))
 const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:data.slice(0,12),additionalData},transferKey,data.slice(12))
 return new Uint8Array(plain)[0]?decoder.decode(plain.slice(1)):plain.slice(1)
}
let frames=[],wake
function relayChannel(){
 return {readyState:'open',bufferedAmount:0,send(value){
 const length=typeof value==='string'?value.length:value.byteLength
 frames.push({value,length})
 this.bufferedAmount+=length;wake?.()
 }}
}
async function syncLoop(){
 let sentSeq=0,ack=0,lastAck=0,packet,errors=0
 while(active&&relaying){
 if(!packet&&frames.length)packet={seq:sentSeq+1,data:await seal(frames[0].value,sentSeq+1)}
 let response
 try{
 response=await api('sync',{ack,...packet});errors=0;lastAck=ack
 }catch(e){
 if(++errors>3||e.message.includes('expired'))throw e
 await wait(500*errors);continue
 }
 if(!active)return
 let moved=false
 if(packet&&response.sent===packet.seq){
 sentSeq=packet.seq;packet=null
 channel.bufferedAmount-=frames.shift().length
 moved=true
 }
 if(response.data&&response.seq===ack+1){
 receive(await unseal(response.data,response.seq))
 ack=response.seq;moved=true
 }
 if(!moved&&lastAck===ack)await new Promise(resolve=>{
 const t=setTimeout(resolve,frames.length?110:1100)
 wake=()=>{clearTimeout(t);resolve()}
 })
 }
}
function connected(useRelay){
 if(!active||paired)return
 paired=true;relaying=useRelay
 if(useRelay){
 pc?.close();channel=relayChannel()
 syncLoop().catch(e=>fail(e.message))
 }else{channel.send('paired');if(confirmed&&host)remove()}
 $('enterBtn').hidden=true
 state('Devices connected',useRelay?'Direct connection unavailable. Transfers use an encrypted relay. Keep both tabs open.':'Both devices can send and receive. Keep this tab open.',useRelay?'Encrypted relay · 30 min session':'Direct connection')
 $('hint').textContent='or paste to send immediately'
 sendNext()
}
async function chooseRoute(){
 const until=Date.now()+7500
 while(active&&!paired){
 const relay=directFailed||Date.now()>until
 const {mode}=await api('route',{ready:directReady,relay})
 if(mode==='direct')return connected(false)
 if(mode==='relay')return connected(true)
 await wait(500)
 }
}
