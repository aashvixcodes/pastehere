
const $=id=>document.getElementById(id),on=(id,f)=>$(id).onclick=f,wait=ms=>new Promise(r=>setTimeout(r,ms))
let timer
function toast(msg){$('toast').textContent=msg;clearTimeout(timer);timer=setTimeout(()=>$('toast').textContent='',4200)}
async function copy(s){try{await navigator.clipboard.writeText(s);toast('Copied')}catch{prompt('Copy this value',s)}}
function random(){return Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')}
const token=random()
let code='',pc,channel,started=false,active=true,paired=false,host=false,link='',pendingOffer,requesting=false
let queue=[],incoming,outgoing,busy=false,sent=0,received=0
const itemLimit=100000000,budget=250000000
function state(title,description,status,pin){
 $('host').hidden=true;$('peer').hidden=false
 $('state').textContent=title;$('detail').textContent=description
 $('pairStatus').textContent=status;$('pairStatus').hidden=!status
 $('pairStatus').classList.toggle('ready',paired)
 $('pin').hidden=!pin;$('pin').textContent=pin||''
 $('restart').textContent=paired?'Disconnect':'Start over'
}
async function api(op,fields={}){
 const r=await fetch('/pair',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op,token,code,...fields}),signal:AbortSignal.timeout(12000),keepalive:op==='remove'})
 if(!r.headers.get('content-type')?.includes('application/json'))throw Error('Could not reach the pairing service.')
 const j=await r.json()
 if(j.error)throw Error(j.error)
 return j
}
function remove(){if(code)api('remove').catch(()=>{})}
function fail(message){
 if(!active)return
 active=false;paired=false;remove();pc?.close()
 $('ask').close()
 for(const item of [incoming,outgoing,...queue])if(item&&!item.done)finish(item,'Transfer interrupted')
 queue=[];incoming=outgoing=null
 state('Not connected',message||'The connection ended. Start a new session to reconnect.','')
 $('enterBtn').hidden=true;$('browse').disabled=$('sendText').disabled=true
}
function reset(){
 if((paired||queue.length||$('items').children.length)&&!confirm('End this session? Save any received files first.'))return
 remove();active=false;pc?.close();location.replace(location.pathname+'?new='+Date.now())
}
on('restart',reset)
on('copyCode',()=>code&&copy(code))
on('copyLink',()=>link&&copy(link))
on('enterBtn',()=>{$('enter').showModal();$('input').focus()})
on('helpBtn',()=>$('help').showModal())
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close())
$('codeForm').onsubmit=e=>{
 e.preventDefault()
 const input=$('input').value.toUpperCase().replace(/[\s-]/g,'')
 if(!/^[A-HJ-NP-Z2-9]{8}$/.test(input)||input===code){$('codeErr').textContent='Use the eight characters from your other device.';return}
 $('enter').close();remove();join(input)
}
function connection(){
 const peer=new RTCPeerConnection({iceServers:[{urls:'stun:stun.cloudflare.com:3478'}]})
 peer.onconnectionstatechange=()=>{
 if(peer.connectionState==='failed'&&!relaying){directFailed=true;if(paired)fail('Connection interrupted. Reconnect to try again.')}
 }
 return peer
}
async function local(desc){
 await pc.setLocalDescription(desc)
 if(pc.iceGatheringState!=='complete')await Promise.race([wait(4200),new Promise(r=>pc.onicegatheringstatechange=()=>{if(pc.iceGatheringState==='complete')r()})])
 return pc.localDescription.sdp
}
function setup(ch){
 channel=ch;ch.binaryType='arraybuffer';ch.bufferedAmountLowThreshold=128*1024
 ch.onclose=ch.onerror=()=>{if(!relaying){directFailed=true;if(paired)fail('Your other device disconnected. Save received files before starting over.')}}
 ch.onmessage=e=>{if(!relaying)try{if(e.data==='paired'){confirmed=true;if(paired&&host)remove();return}receive(e.data)}catch{fail('The other device sent invalid data.')}}
 ch.onopen=()=>{directReady=true}
 if(ch.readyState==='open')directReady=true
}
async function poll(expected){
 let errors=0
 while(active&&expected===code&&!paired){
 await wait(document.hidden?3600:1600)
 if(!active||expected!==code||paired)return
 let data
 try{data=await api('poll');errors=0}catch(e){if(++errors<2)continue;throw e}
 if(!active||expected!==code||paired)return
 if(host&&data.offer){
 pendingOffer=data.offer
 $('compare').textContent=await exchange(data.key);$('enterBtn').hidden=true
 $('ask').showModal();return
 }
 if(!host&&data.answer){
 state('Connecting…','Keep both screens open.','Establishing a direct link')
 if(data.answer==='relay')directFailed=true
 else try{await pc.setRemoteDescription({type:'answer',sdp:data.answer})}catch{directFailed=true}
 await chooseRoute();return
 }
 }
}
async function create(){
 host=true
 const data=await api('create',{key:publicKey})
 if(!host)return
 code=data.code;link=location.origin+location.pathname+'#'+code
 const qr=qrcode(0,'M');qr.addData(link);qr.make()
 $('qr').innerHTML=qr.createSvgTag({cellSize:5,margin:7,scalable:true})
 $('number').textContent=code.slice(0,4)+' '+code.slice(4)
 setTimeout(()=>{if(active&&host&&!started&&!paired&&!pendingOffer){remove();create().catch(e=>fail(e.message))}},570000)
 await poll(code)
}
async function join(value){
 host=false;started=true;code=value
 $('enterBtn').hidden=true
 state('Connecting…','Preparing your secure channel.','Finding a direct path')
 try{
 let sdp='relay'
 try{pc=connection();setup(pc.createDataChannel('pastehere',{ordered:true}));sdp=await local(await pc.createOffer())}catch{directFailed=true}
 const remote=await api('offer',{sdp,key:publicKey})
 const pin=await exchange(remote.key)
 state('Confirm on the other device','Check this number on the first screen, then choose Accept.','Waiting for approval',pin)
 await poll(code)
 }catch(e){fail(e.message)}
}
on('reject',()=>{remove();location.replace(location.pathname+'?new='+Date.now())})
$('ask').oncancel=e=>{e.preventDefault();$('reject').click()}
on('accept',async()=>{
 $('ask').close();started=true
 try{
 state('Connecting…','Keep both devices online.','Establishing a direct link')
 let sdp='relay'
 if(pendingOffer!=='relay')try{
 pc=connection();pc.ondatachannel=e=>setup(e.channel)
 await pc.setRemoteDescription({type:'offer',sdp:pendingOffer})
 sdp=await local(await pc.createAnswer())
 }catch{directFailed=true}
 await api('answer',{sdp});await chooseRoute()
 }catch(e){fail(e.message)}
})
function tab(text){
 $('typing').hidden=!text;$('drop').hidden=text
 for(const id of ['textTab','fileTab']){let sel=(id==='textTab')===text;$(id).classList.toggle('active',sel);$(id).setAttribute('aria-pressed',sel)}
 if(text)$('message').focus()
}
on('fileTab',()=>tab(false));on('textTab',()=>tab(true))
on('browse',()=>$('picker').click())
$('picker').onchange=e=>{addFiles(e.target.files);e.target.value=''}
$('message').oninput=()=>$('chars').textContent=$('message').value.length.toLocaleString()+' characters'
$('message').onkeydown=e=>{if(e.key==='Enter'&&(e.metaKey||e.ctrlKey))$('sendText').click()}
on('sendText',()=>{
 const s=$('message').value
 if(!s.trim())return toast('Type or paste something first.')
 if(enqueue(new Blob([s]),'Text','text',s)){$('message').value='';$('message').oninput()}
})
document.onpaste=e=>{
 if(document.querySelector('dialog[open]')||!active)return
 if(e.clipboardData.files.length){e.preventDefault();addFiles(e.clipboardData.files)}
 else if(e.target!==$('message')){
 let s=e.clipboardData.getData('text/plain')
 if(!s)return
 if(s.length>24000)return toast('Text limit is 24,000 characters.')
 tab(true);$('message').value=s;$('message').oninput()
 e.preventDefault()
 }
}
document.ondragover=e=>{e.preventDefault();$('drop').classList.add('drag')}
document.ondragleave=()=>$('drop').classList.remove('drag')
document.ondrop=e=>{e.preventDefault();$('drop').classList.remove('drag');if(active&&!document.querySelector('dialog[open]'))addFiles(e.dataTransfer.files)}
function addFiles(files){for(let file of files)enqueue(file,file.name,'file')}
const size=n=>n<1000?n+' B':n<1e6?(n/1e3).toFixed(1)+' KB':(n/1e6).toFixed(1)+' MB'
function make(tag,parent,value){
 let node=document.createElement(tag);if(value!=null)node.textContent=value;parent.append(node);return node
}
function entry(meta,description){
 $('log').hidden=false
 let el=document.createElement('div');$('items').prepend(el)
 let box=make('div',el);box.className='entry'
 let title=make('strong',box,meta.name),label=make('small',box,description),bar=make('progress',box)
 bar.max=meta.size||1;bar.value=0
 return {meta,el,box,title,label,bar}
}
function finish(item,status){
 item.label.textContent=status+' · '+size(item.meta.size);item.bar.remove();item.done=true;item.el.dataset.done='yes'
 item.el.querySelector('.cancel')?.remove()
}
function enqueue(file,name,kind,text){
 if(!active)return false
 if(file.size>itemLimit||sent+file.size>budget){toast('Limit reached. Up to 100 MB per item and 250 MB per session.');return false}
 const meta={kind,name:name.slice(0,240),size:file.size,type:file.type.slice(0,128),id:random()}
 const item=entry(meta,(paired?'Queued':'Waiting for a device')+' · '+size(file.size))
 if(text)item.title.textContent=text.slice(0,140)
 item.file=file;sent+=file.size
 let cancel=make('button',item.el,'Remove');cancel.className='cancel'
 cancel.onclick=()=>{queue=queue.filter(x=>x!==item);sent-=file.size;item.el.remove();$('log').hidden=!$('items').children.length}
 queue.push(item)
 if(!paired)toast('Queued. Connect a device to send.')
 sendNext();return true
}
async function sendNext(){
 if(busy||!paired||!queue.length)return
 busy=true;outgoing=queue.shift()
 const item=outgoing
 item.el.querySelector('.cancel').remove();item.label.textContent='Sending…'
 try{
 channel.send(JSON.stringify({op:'start',...item.meta}))
 const step=relaying?262144:16384
 for(let pos=0;pos<item.file.size;pos+=step){
 while(channel.bufferedAmount>512*1024&&paired)await wait(18)
 if(!paired)return
 const buf=await item.file.slice(pos,pos+step).arrayBuffer()
 channel.send(buf);item.bar.value+=buf.byteLength
 item.label.textContent='Sending · '+Math.floor(item.bar.value/item.file.size*100)+'%'
 }
 channel.send(JSON.stringify({op:'end',id:item.meta.id}))
 item.label.textContent='Waiting for receipt…'
 item.file=null
 }catch{fail('Could not read or send this item.')}
}
function receive(data){
 if(data instanceof ArrayBuffer){
 if(!incoming||data.byteLength===0||incoming.length+data.byteLength>incoming.meta.size)throw Error()
 incoming.parts.push(data);incoming.length+=data.byteLength;incoming.bar.value=incoming.length
 return
 }
 const m=JSON.parse(data)
 if(m.op==='ack'&&outgoing?.meta.id===m.id&&outgoing){
 finish(outgoing,'Delivered');outgoing=null;busy=false;sendNext();return
 }
 if(m.op==='start'&&!incoming){
 if(!['text','file'].includes(m.kind)||typeof m.name!=='string'||typeof m.id!=='string'||m.name.length>240||!Number.isInteger(m.size)||m.size<0||m.size>itemLimit||received+m.size>budget||m.kind==='text'&&m.size>100000)throw Error()
 received+=m.size
 incoming=entry(m,'Receiving · '+size(m.size));incoming.parts=[];incoming.length=0;return
 }
 if(m.op!=='end'||!incoming||incoming.meta.id!==m.id||incoming.length!==incoming.meta.size)throw Error()
 const item=incoming,meta=item.meta
 incoming=null
 const image=/^image\/(png|jpeg|webp|gif)$/i.test(meta.type)
 const file=new Blob(item.parts,{type:image?meta.type:'application/octet-stream'})
 item.parts=null
 finish(item,'Received')
 if(meta.kind==='text'){
 file.text().then(s=>{
 item.title.remove()
 let pre=document.createElement('pre');pre.textContent=s;item.box.prepend(pre)
 make('button',item.el,'Copy').onclick=()=>copy(s)
 })
 }else{
 const url=URL.createObjectURL(file);item.el.dataset.url=url
 if(image&&file.size<15000000){let img=new Image();img.src=url;img.alt='';item.el.prepend(img)}
 make('button',item.el,'Save').onclick=()=>{
 const a=document.createElement('a');a.download=meta.name.replace(/[\/\\\u0000-\u001f\u202a-\u202e]/g,'_')||'download';a.href=url;a.click()
 }
 }
 channel.send(JSON.stringify({op:'ack',id:m.id}))
 toast('Received '+(meta.kind==='text'?'text':'a file')+' · See Transfers')
}
on('clear',()=>{for(let el of $('items').querySelectorAll('[data-done]')){if(el.dataset.url)URL.revokeObjectURL(el.dataset.url);el.remove()}$('log').hidden=!$('items').children.length})
const invite=location.hash.slice(1)
history.replaceState(null,'',location.pathname)
initialize().then(()=>{
 if(/^[A-Z2-9]{8}$/.test(invite))return join(invite)
 return create()
}).catch(e=>fail(e.message))

