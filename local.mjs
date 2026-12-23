import {createServer} from 'node:http'
import {DatabaseSync} from 'node:sqlite'
import fs from 'node:fs'
import './build.mjs'
const db=new DatabaseSync(':memory:')
for(const f of fs.readdirSync('drizzle').sort())if(f.endsWith('.sql'))db.exec(fs.readFileSync('drizzle/'+f,'utf8'))
const DB={prepare(sql){return {bind(...args){return {run:()=>db.prepare(sql).run(...args),first:()=>db.prepare(sql).get(...args)}}}}}
const {default:worker}=await import('./dist/server/index.js')
createServer(async(req,res)=>{
 let body='';for await(let c of req)body+=c
 let result=await worker.fetch(new Request('http://127.0.0.1:3250'+req.url,{method:req.method,headers:req.headers,body:body||undefined}),{DB})
 res.writeHead(result.status,Object.fromEntries(result.headers));res.end(await result.text())
}).listen(3250,'127.0.0.1',()=>console.log('http://127.0.0.1:3250'))

