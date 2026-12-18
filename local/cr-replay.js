;(()=>{
const game=document.currentScript.dataset.game
if(parent===window||!game)return
const ref=new URL(document.referrer||'https://c333s-wq.github.io')
const target=['localhost','127.0.0.1'].includes(ref.hostname)?ref.origin:'https://c333s-wq.github.io'
let server, room, players=new Map(), shots=[], meshes, budget, lastScan
function stop(){
 if(room)parent.postMessage({replay:1,game,end:true},target)
 room=null
 players.clear();mapName='';mapRoom=null;mapDone=false
 shots=[]
}
function start(id){
 stop()
 room=id
 meshes=new Map()
 budget=650000
 lastScan=-Infinity
}
function frame(rows,world=[]){
 if(!room)return
 parent.postMessage({replay:1,game,mapName,rows,world,shots:shots.splice(0,128)},target)
}
const round=x=>Math.round(x*1000)/1000
const xyz=v=>[v.x,v.y,v.z].map(round)
const quat=q=>[...xyz(q),round(q.w)]
function scan(root,actors){
 const world=[]
 for(const kind of ['model','render'])for(const c of root.findComponents(kind)){
  if(!c.enabled||!c.entity.enabled)continue
  let node=c.entity
  while(node&&!actors.has(node)&&!node.camera&&!node.screen)node=node.parent
  if(node&&!actors.has(node))continue
  const owner=actors.get(node)
  for(const mi of c.meshInstances||[]){
   if(mi.visible===false||meshes.has(mi)||!budget)continue
   meshes.set(mi,true)
   try{
    const mesh=mi.mesh, pos=[],idx=[]
    if(mesh.vertexBuffer.numVertices>budget||meshes.size>5000)continue
    mesh.getPositions(pos)
    if(mesh.indexBuffer?.[0])mesh.getIndices(idx)
    if(!pos.length||idx.length>300000||pos.length%3||idx.length>pos.length*8)continue
    const matrix=mi.node.getWorldTransform().clone()
    if(owner)matrix.mul2(node.getWorldTransform().clone().invert(),matrix.clone())
    const color=mi.material.diffuse
    world.push([owner||'',pos.map(round),idx,Array.from(matrix.data),color?[color.r,color.g,color.b]:[.5,.55,.6]])
    budget-=pos.length/3
   }catch{}
  }
 }
 return world
}
function playcanvas(){
 const root=window.pc?.app?.root
 if(game==='co2'&&root&&!server)server=root.findComponents('script').find(c=>c.smartFoxServer)?.smartFoxServer
 const connection=game==='co2'?server?.sfs:window.sfs
 const r=connection?.lastJoinedRoom
 if(!root||!r?.isGame)return stop()
 if(room!==String(r.id))start(String(r.id))
 mapName=String(r.name||'').split('|')[3]?.slice(0,64)||''
 const rows=[], actors=new Map()
 const cam=root.findComponents('camera').find(c=>c.enabled&&c.entity.enabled&&c.projection===0)?.entity
 for(const c of root.findComponents('script')){
  const e=c.entity, local=c.firstPersonMovement, s=local||c.remotePlayer
  if(!s||s.enabled===false||!c.enabled||!e.enabled||e.name==='RemoteHidden')continue
  const user=local?connection.mySelf:s.user||s.sfsUser||s.player
  const id=e.getGuid(), name=user?.name||s.username||s.playerName
  actors.set(e,id)
  const eye=local&&cam
  rows.push([id,typeof name==='string'?name.slice(0,48):e.name,xyz(e.getPosition()),quat(e.getRotation()),
    eye?[...xyz(eye.getPosition()),...quat(eye.getRotation())]:null,Number.isFinite(s.health)?s.health:null,
    String(c.weaponManager?.currentWeapon?.name||s.currentWeapon?.name||s.currentactiveweapon?.name||'').slice(0,50)])
 }
 let world=[]
 if(rows.length&&performance.now()-lastScan>2500){
  lastScan=performance.now()
  world=scan(root,actors)
 }
 frame(rows,world)
}
function variables(id,list){
 const row=players.get(String(+id))
 if(!row)return
 for(const [key,,value] of list||[]){
  if(key==='Health')row[5]=+value
  if(key==='CurrentWeapon'&&typeof value==='string')row[6]=value.slice(0,50)
  const bytes=value?.Position?.v
  if(key!=='Position'||bytes?.length!==14)continue
  const v=new DataView(bytes.buffer,bytes.byteOffset,14)
  const p=[-v.getFloat32(2),v.getFloat32(6),v.getFloat32(10)].map(round)
  if(row[2]){
   const dx=p[0]-row[2][0],dz=p[2]-row[2][2]
   if(Math.hypot(dx,dz)>.01){
    const a=Math.atan2(-dx,-dz)/2
    row[3]=[0,Math.sin(a),0,Math.cos(a)]
   }
  }
  row[2]=p
 }
}
function join([id,name,,,list]){
 players.set(String(+id),[String(+id),String(name).slice(0,48),null,[0,0,0,1],null,null,''])
 variables(id,list)
}
let selfId, mapRoom, mapName='', mapDone=false
// Unity sends positions in a left-handed system. Mirror X for the viewer.
function unityCamera(){
 const row=players.get(selfId)
 if(!row?.[2]||typeof cameraRay!=='function')return
 row[4]=null
 try{
  const ray=cameraRay()
  if(!ray)return
  const [x,y,z]=ray.d, yaw=Math.atan2(x,-z)/2, pitch=Math.atan2(y,Math.hypot(x,z))/2
  const a=Math.sin(yaw), b=Math.cos(yaw), c=Math.sin(pitch), d=Math.cos(pitch)
  const eye=[-ray.o[0],ray.o[1],ray.o[2]]
  if(Math.hypot(...eye.map((v,i)=>v-row[2][i]))>5)return
  row[3]=[0,a,0,b]
  row[4]=[...eye,b*c,a*d,-a*c,b*d].map(round)
 }catch{}
}
function unityWorld(){
 if(mapDone||!mapRoom||!players.size)return []
 const data=mapRoom.vars.get('MapData')?.[2]??(typeof roomMap==='function'?roomMap(mapRoom):undefined)
 if(typeof data!=='string')return []
 mapDone=true
 const world=[],vector=s=>s?.replace(/[()]/g,'').split(',').map(Number)
 for(const entry of data.split('/',20000)){
  const [kind,p,r,s,mat]=entry.split('!')
  if(!/^Cube(?:\b|$)/i.test(kind))continue
  const center=vector(p),angles=vector(r),scale=vector(s)
  if(![center,angles,scale].every(v=>v?.length===3&&v.every(n=>Number.isFinite(n)&&Math.abs(n)<100000)))continue
  const [x,y,z]=angles.map(a=>a*Math.PI/180)
  const [sx,sy,sz]=[x,y,z].map(Math.sin),[cx,cy,cz]=[x,y,z].map(Math.cos)
  const [w,h,d]=scale
  const m=[-w*(cy*cz+sy*sx*sz),w*cx*sz,w*(cy*sx*sz-sy*cz),0,
   h*(cy*sz-sy*sx*cz),h*cx*cz,h*(sy*sz+cy*sx*cz),0,
   -d*sy*cx,-d*sx,d*cy*cx,0,-center[0],center[1],center[2],1]
  const color=/lava/i.test(mat)?[1,.12,.02]:/grass/i.test(mat)?[.18,.34,.19]:[.34,.38,.43]
  const pos=[]
  for(let i=0;i<8;i++)pos.push((i&1)-.5,((i>>1)&1)-.5,((i>>2)&1)-.5)
  world.push(['',pos,[0,1,3,0,3,2,4,6,7,4,7,5,0,4,5,0,5,1,2,3,7,2,7,6,0,2,6,0,6,4,1,5,7,1,7,3],m.map(round),color])
  if(world.length>=3000)break
 }
 return world
}
function unityTick(){
 if(!room)return
 unityCamera()
 const rows=[...players.values()].filter(r=>r[2])
 frame(rows,rows.length?unityWorld():[])
}
function receive({a,p}){
 if(+a===1&&p.id!=null)selfId=String(+p.id)
 if(+a===4&&p.r){
  stop()
  if(+p.r[0]){start(String(+p.r[0]));p.ul.forEach(join)
   const name=String(p.r[1]||'')
   mapName=name.split('|')[3]?.slice(0,64)||''
   mapRoom={name,vars:new Map((p.r[8]||[]).map(v=>[v[0],v]))}}
 }else if(room){
  if(+a===12)variables(p.u,p.vl)
  if(+p.r!==+room)return
  if(+a===1000)join(p.u)
  if(+a===1004){if(String(+p.u)===selfId)return stop();players.delete(String(+p.u))}
  if(+a===7&&p.p?.mode==='SendSingleShot')shots.push(String(+p.u))
 }
}
if(game==='co'||game==='co16'){
 window.WebSocket=new Proxy(window.WebSocket,{construct(Base,args){
  const sock=new Base(...args)
  if(new URL(args[0],location.href).pathname!=='/websocket')return sock
  let callback,closed=false,queue=Promise.resolve()
  Object.defineProperty(sock,'onmessage',{configurable:true,set(fn){callback=fn},get(){
   return function(event){
    queue=queue.then(async()=>{const data=event.data instanceof Blob?await event.data.arrayBuffer():event.data;if(!closed)receive(SFS.decode(data))}).catch(()=>{})
    return callback?.call(sock,event)
   }
  }})
  const send=sock.send,close=sock.close
  sock.send=function(data){
   try{if(room&&SFS.decode(data).p?.p?.mode==='SendSingleShot')shots.push(String(sock.userId))}catch{}
   return send.call(this,data)
  }
  sock.close=function(...args){closed=true;stop();return close.apply(this,args)}
  return sock
 }})
 setInterval(unityTick,100)
}else{
 addEventListener('pointerdown',e=>{if(room&&e.button===0&&document.pointerLockElement)shots.push('local')})
 setInterval(playcanvas,100)
}
addEventListener('pagehide',stop)
})()
;

