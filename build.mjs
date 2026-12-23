import fs from 'node:fs'
fs.mkdirSync('dist/server',{recursive:true})

const app=fs.readFileSync('relay.js','utf8')+'\n'+fs.readFileSync('main.js','utf8')
new Function(app)
const page=fs.readFileSync('index.html','utf8').trim().replace('/*QR*/',()=>fs.readFileSync('qr.js','utf8')).replace('/*MAIN*/',()=>app)
fs.writeFileSync('dist/server/index.js',fs.readFileSync('worker.mjs','utf8').replace('__PAGE__',()=>JSON.stringify(page)))
