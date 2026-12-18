;(()=>{
const game=document.currentScript.dataset.game
if(parent===window||!game)return
const ref=new URL(document.referrer||'https://c333s-wq.github.io')
const target=['localhost','127.0.0.1'].includes(ref.hostname)?ref.origin:'https://c333s-wq.github.io'
let holdingC=false,notice,hideNotice,replyTimer
function showNotice(message){
 if(!notice){
  notice=document.createElement('div')
  notice.setAttribute('role','status')
  notice.style.cssText='position:fixed;top:6%;left:50%;transform:translateX(-50%);z-index:2147483647;pointer-events:none;background:#101722eb;color:white;border-left:4px solid #ec4053;border-radius:4px;padding:9px 14px;font:600 14px/1.4 system-ui;text-align:center'
 }
 ;(document.fullscreenElement||document.body).append(notice)
 notice.textContent=message
 clearTimeout(hideNotice)
 hideNotice=setTimeout(()=>notice.remove(),3500)
}
addEventListener('message',e=>{
 if(e.source!==parent||e.origin!==target||e.data?.replayStatus!==1||e.data.game!==game)return
 if(e.data.state==='recording')return showNotice('● Grabando objetos 3D · C + = para descargar')
 clearTimeout(replyTimer)
 if(e.data.state==='download')showNotice('Descarga solicitada · '+e.data.file)
 else if(e.data.state==='empty')showNotice('Aún no hay una partida grabada')
 else showNotice('No se pudo exportar. Prueba en Replays.')
})
addEventListener('keydown',e=>{
 if(!e.isTrusted||e.repeat||e.isComposing||e.altKey||e.ctrlKey||e.metaKey)return
 if(e.target?.isContentEditable||e.target?.closest?.('input,textarea,select'))return
 if(e.code==='KeyC'){holdingC=true;return}
 if(!holdingC||(e.key!=='='&&e.code!=='Equal'&&e.code!=='NumpadEqual'))return
 e.preventDefault()
 e.stopImmediatePropagation()
 if(!room)return showNotice('Entra en una partida para grabar')
 clearTimeout(replyTimer)
 replyTimer=setTimeout(()=>showNotice('Sin respuesta del menú. Comprueba Replays.'),4000)
 parent.postMessage({replay:1,game,exportNow:true},target)
},true)
addEventListener('keyup',e=>{if(e.code==='KeyC')holdingC=false},true)
addEventListener('blur',()=>{holdingC=false})
let job,pending=[],held,animated,lastWeapon,textureBudget,textures,server, room, players=new Map(), shots=[], meshes, budget, lastScan,sceneReady
const lateMaterials=new Map()
const listeners=new Map()
let sounds=[],ui,localId,magazine,lastSingle=-Infinity
function watchSound(root){
 for(const c of root.findComponents('sound')){
  if(listeners.has(c))continue
  const play=(slot,instance)=>{
   if(!room||sounds.length>=96)return
   const name=slot.name
   let kind
   if(/^(Fire|M1911|Beretta.*|Desert Eagle|Benelli M4|SPAS12|Sawed-off|AKS-74U|M16|AK47|Famas|QBZ-95|XM8|M24|M110-SASS|SVD-Dragunov|MP5|MP7|UMP45|P90|Grenade Launcher|Magnum 357|Armsel Striker|MG36|MG4|SA80|AWM|CPW|Taser|PDR|AMR|TOZ-194|RPG|M64|AR-15|FN SCAR|HMG|Barrett M95|Revolver|Blaster|Vector|CQ16|MissileLaunch)$/i.test(name))kind='shot'
   else if(/step|^Land$/i.test(name))kind='step'
   else if(/reload|noammo|ready|takein/i.test(name))kind='reload'
   else if(/hit|impact|explosion|death|knife|melee|grenade|stab|kill|blood|headshot|punch|^bat$/i.test(name))kind='effect'
   else return
   let node=c.entity
   while(node&&!node.script?.remotePlayer&&!node.script?.firstPersonMovement)node=node.parent
   const id=node?.getGuid()||(c.entity.name==='GameManager'||!c.positional?localId:'')||''
   const pos=c.positional?xyz(c.entity.getPosition()):null
   const asset=String(slot.asset?.id??slot.asset)
   sounds.push([id,asset,kind,pos,instance?.pitch||1,instance?.volume??1,performance.now()])
   if(kind==='shot')shots.push(id)
  }
  c.on('play',play)
  listeners.set(c,play)
 }
}
function stop(){
 if(room)parent.postMessage({replay:1,game,end:true},target)
 room=null;job=null;pending=[]
 lateMaterials.clear()
 for(const [c,play] of listeners)c.off('play',play)
 listeners.clear();sounds=[];ui=localId=null
 magazine=null;lastSingle=-Infinity
 players.clear();mapName='';mapRoom=null;mapDone=false
 shots=[]
}
function start(id){
 stop()
 room=id
 meshes=new Map();held=new Map();animated=new Map();lastWeapon=''
 budget=650000;textureBudget=24000000;textures=new WeakMap()
 lastScan=null;sceneReady=0
}
function frame(rows,world=[]){
 if(!room)return
 const now=performance.now()
 for(const s of sounds)s[6]=Math.min(500,Math.round(now-s[6]))
 parent.postMessage({replay:1,game,mapName,rows,world,shots:shots.splice(0,128),sounds},target)
 sounds=[]
}
const round=x=>Math.round(x*1000)/1000
const xyz=v=>[v.x,v.y,v.z].map(round)
const quat=q=>[...xyz(q),round(q.w)]
// Basis and GPU-only assets have no DOM image. Sample the material on a
// dedicated render target, never the framebuffer being shown to the player.
function unpackTexture(t,ctx,w,h){
 const device=pc.app.graphicsDevice
 if(!device?.gl||!pc.drawTexture||!t.width||!t.height||t.cubemap||t.volume)return false
 const previous=device.getRenderTarget()
 const color=new pc.Texture(device,{width:w,height:h,format:pc.PIXELFORMAT_R8_G8_B8_A8,mipmaps:false})
 const rt=new pc.RenderTarget({colorBuffer:color,depth:false})
 try{
  pc.drawTexture(device,t,rt)
  device.setRenderTarget(rt)
  device.updateBegin()
  const image=ctx.createImageData(w,h)
  device.readPixels(0,0,w,h,new Uint8Array(image.data.buffer))
  device.updateEnd()
  if(!image.data.some(x=>x))return false
  ctx.putImageData(image,0,0)
  return true
 }finally{
  device.setRenderTarget(previous)
  rt.destroy()
  color.destroy()
 }
}
function surface(mesh,material,buffer){
 const t=material.diffuseMap||material.emissiveMap
 if(!t||!mesh.getUvs)return null
 const uv=buffer.uv
 if(!uv.length)mesh.getUvs(0,uv)
 if(uv.length!==mesh.vertexBuffer.numVertices*2)return null
 let image=textures.get(t)
 if(!image){
  const source=t.getSource?.()
  const width=source?.width||t.width,height=source?.height||t.height
  if(!width||!height||width*height<=1||textureBudget<512)return null
  const canvas=document.createElement('canvas'),limit=textureBudget<3000000?192:512
  const scale=Math.min(1,limit/Math.max(width,height))
  canvas.width=Math.max(1,Math.round(width*scale))
  canvas.height=Math.max(1,Math.round(height*scale))
  const ctx=canvas.getContext('2d')
  if(source?.width&&source.height){
   if(source.complete===false)return null
   ctx.drawImage(source,0,0,canvas.width,canvas.height)
  }else if(!unpackTexture(t,ctx,canvas.width,canvas.height))return null
  image=canvas.toDataURL('image/webp',.86)
  if(!image.startsWith('data:image/')||image.length>textureBudget)return null
  textureBudget-=image.length
  textures.set(t,image)
 }
 const tile=material.diffuseMapTiling,offset=material.diffuseMapOffset
 return [uv,image,(v,i)=>round(v*((i%2?tile?.y:tile?.x)??1)+((i%2?offset?.y:offset?.x)??0))]
}
function rigFor(mi,remap){
 const bones=mi.skinInstance?.matrices?.length
 if(!bones||bones>192)return null
 const indices=[],weights=[]
 mi.mesh.getVertexStream('BLENDINDICES',indices)
 mi.mesh.getVertexStream('BLENDWEIGHT',weights)
 if(indices.length!==mi.mesh.vertexBuffer.numVertices*4||indices.length!==weights.length)return null
 const joints=[],influence=[]
 for(const i of remap.size?remap.keys():Array.from({length:indices.length/4},(_,n)=>n)){
  for(let k=i*4;k<i*4+4;k++){
   joints.push(weights[k]?indices[k]:0)
   influence.push(weights[k])
  }
 }
 return [bones,joints,influence]
}
// PlayCanvas has already combined the animation, inverse bind pose and root
// transform here. Store the affine rows, without rounding away finger motion.
function palette(mi){
 const bones=mi.skinInstance.matrices
 const values=new Float32Array(bones.length*12)
 let offset=0
 for(const bone of bones){
  for(let i=0;i<16;i++)if(i%4!==3)values[offset++]=bone.data[i]
 }
 return btoa(String.fromCharCode(...new Uint8Array(values.buffer)))
}
function live(c){
 return c.entity?.enabled&&(c.entity.model===c||c.entity.render===c)&&c.enabled
}
function* scan(root,actors,cam,includeMap){
 const buffers=new WeakMap()
 const components=['model','render'].flatMap(kind=>root.findComponents(kind))
 // Record players and equipment before the potentially large map.
 const parentFor=c=>{
  let node=c.entity
  while(node&&!actors.has(node)&&!node.camera&&!node.screen)node=node.parent
  return node
 }
 const ordered=components.map(c=>[c,parentFor(c)]).sort((a,b)=>Number(!!b[1])-Number(!!a[1]))
 for(const [c,node] of ordered){
  if(!live(c)||(!node&&!includeMap))continue
  const hands=cam&&node===cam
  if(node&&!actors.has(node)&&!hands)continue
  const actor=actors.get(node)
  if(!actor&&!hands&&(/^(collider|trigger|hitbox|debug|preview|spawnpoint|bullet[ _-]?hole|muzzle[ _-]?flash)/i.test(c.entity.name)||c.entity.getPosition().y < -900))continue
  for(const mi of c.meshInstances||[]){
   if(mi.visible===false||meshes.has(mi)||!budget)continue
   try{
    const mesh=mi.mesh,idx=[]
    if(mesh.primitive?.[0]&&mesh.primitive[0].type!==pc.PRIMITIVE_TRIANGLES)continue
    const buffer=buffers.get(mesh.vertexBuffer)||{pos:[],uv:[]}
    buffers.set(mesh.vertexBuffer,buffer)
    const pos=buffer.pos
    if(mesh.vertexBuffer.numVertices>1000000||meshes.size>5000)continue
    if(!pos.length)mesh.getPositions(pos)
    if(mesh.indexBuffer?.[0])mesh.getIndices(idx)
    if(!pos.length||idx.length>300000||pos.length%3||idx.length>pos.length*8)continue
    const arm=/hands?|sleeve|arm[_s.]/i.test([mi.material.diffuseMap?.name,mi.node.name].join(' '))
    const owner=hands?(arm?'@view':'@weapon')+held.size:actor
    const matrix=mi.node.getWorldTransform().clone()
    if(owner)matrix.mul2(node.getWorldTransform().clone().invert(),matrix.clone())
    const color=mi.material.diffuse
    let texture=null
    try{texture=surface(mesh,mi.material,buffer)}catch{}
    // Submeshes often share the whole level's vertex buffer.
    const remap=new Map(),vertices=[],coords=[]
    if(idx.length){
     for(let i=0;i<idx.length;i++){
      const n=idx[i]
      if(!remap.has(n)){
       remap.set(n,remap.size)
       vertices.push(pos[n*3],pos[n*3+1],pos[n*3+2])
       if(texture)coords.push(texture[0][n*2],texture[0][n*2+1])
      }
      idx[i]=remap.get(n)
     }
     if(texture)texture[0]=coords
    }
    if(texture)texture=[texture[0].map(texture[2]),texture[1]]
    const points=idx.length?vertices:pos
    if(points.length/3>budget)continue
    const data=[owner||'',owner?points:points.map(round),idx,Array.from(matrix.data),color?[color.r,color.g,color.b]:[.5,.55,.6],texture]
    const rig=owner?rigFor(mi,remap):null
    if(actor){
     const key='@part'+animated.size
     data.push([key,rig])
     animated.set(mi,{key,actor,c,node,rig:!!rig})
    }
    if(hands&&rig)data.push([owner,rig])
    const index=meshes.size
    meshes.set(mi,index)
    if(!texture)lateMaterials.set(mi,{index,indices:[...remap.keys()],c,data})
    pending.push(data)
    if(hands)held.set(mi,{owner,c,rig:!!rig})
    budget-=points.length/3
    yield
   }catch{}
  }
 }
 // Map, character and weapon materials can load well after their geometry.
 for(const [mi,{index,indices,c,data}] of lateMaterials){
  if(!live(c)||!mi.mesh)continue
  try{
   const tex=surface(mi.mesh,mi.material,{uv:[]})
   if(!tex)continue
   const uv=indices.length?indices.flatMap(i=>[tex[0][2*i],tex[0][2*i+1]]):tex[0]
   const texture=[uv.map(tex[2]),tex[1]]
   if(pending.includes(data))data[5]=texture
   else parent.postMessage({replay:1,game,materialIndex:index,texture},target)
   lateMaterials.delete(mi)
   yield
  }catch{}
 }
}
// Keep encoding work out of the player sampling loop.
function pump(task){
 if(job!==task)return
 const until=performance.now()+5
 do{
  if(task.next().done){job=null;return}
 }while(performance.now()<until)
 setTimeout(()=>pump(task),5)
}
function playcanvas(){
 const root=window.pc?.app?.root
 if(game==='co2'&&root&&!server)server=root.findComponents('script').find(c=>c.smartFoxServer)?.smartFoxServer
 const connection=game==='co2'?server?.sfs:window.sfs
 const r=connection?.lastJoinedRoom
 if(!root||!r?.isGame)return stop()
 if(room!==String(r.id))start(String(r.id))
 mapName=String(r.name||'').split('|')[game==='co2'?0:3]?.slice(0,64)||''
 const rows=[], actors=new Map()
 let localRow,feet
 const scripts=root.findComponents('script')
 const cameras=root.findComponents('camera').filter(c=>c.enabled&&c.entity.enabled&&c.projection===0)
 const preferred=scripts.find(c=>c.firstPersonMovement&&c.entity.enabled)?.firstPersonMovement.camera
 const cam=(cameras.find(c=>c.entity===preferred)||cameras[0])?.entity
 for(const c of scripts){
  const e=c.entity, local=c.firstPersonMovement, s=local||c.remotePlayer
  if(!s||s.enabled===false||!c.enabled||!e.enabled||e.name==='RemoteHidden')continue
  const position=e.getPosition()
  // Online 2 parks pooled players far outside the map before spawning.
  if(position.y < -900||Math.abs(position.x)>9000&&Math.abs(position.z)>9000)continue
  const user=local?connection.mySelf:s.user||s.sfsUser||s.player
  const id=e.getGuid(), name=user?.name||s.username||s.DrawPlayerNameText?.element?.text||s.playerName
  actors.set(e,id)
  const eye=local&&cam&&cam.getPosition().distance(position)<15?cam:null
  rows.push([id,typeof name==='string'?name.slice(0,48):e.name,xyz(position),quat(e.getRotation()),
    eye?[...xyz(eye.getPosition()),...quat(eye.getRotation()),eye.camera.fov,!!eye.camera.horizontalFov]:null,Number.isFinite(s.health)?s.health:null,
    String(c.weaponManager?.currentweapon?.name||c.weaponManager?.currentWeapon?.name||s.currentWeapon?.name||s.currentactiveweapon?.name||'').slice(0,50)])
  if(local){
   localRow=rows.at(-1);localId=id
   const shape=e.collision
   feet=(shape?.type==='sphere'?shape.radius:shape?.height/2)-(shape?.linearOffset?.y||0)
  }
 }
 if(rows.length&&lastScan===null){
  lastScan=-Infinity
  sceneReady=performance.now()+1400
 }
 const now=performance.now(),includeMap=now>=sceneReady
 if(!job&&rows.length&&(now-lastScan>1800||(includeMap&&lastScan<sceneReady)||localRow?.[6]!==lastWeapon)){
  lastScan=now
  lastWeapon=localRow?.[6]
  watchSound(root)
  const player=root.findByName?.('PlayerUI')
  ui=[player?.findByName('Ammo')||player?.findByName('MainWeaponAmmo'),root.findByName?.('Top_Timer')?.findByName('Text')||root.findByName?.('TopTimerText')]
  job=scan(root,actors,cam,includeMap)
  pump(job)
 }
 if(localRow&&cam&&held.size){
  const inv=cam.getWorldTransform().clone().invert(),pose=[]
  for(const [mi,{owner,c,rig}] of held){
   if(!live(c)||mi.visible===false||!mi.node||pose.length>=64)continue
   const m=inv.clone().mul(mi.node.getWorldTransform())
   const entry=[owner,Array.from(m.data)]
   if(rig&&mi.skinInstance)entry.push(palette(mi))
   pose.push(entry)
  }
  localRow.push(pose)
 }
 for(const [mi,part] of animated){
  const {key,actor,c,node,rig}=part
  if(!live(c)||mi.visible===false||!mi.node||rig&&!mi.skinInstance)continue
  const row=rows.find(r=>r[0]===actor)
  if(!row)continue
  const parts=row[7]??(row[7]=[])
  if(parts.length>=64)continue
  const m=node.getWorldTransform().clone().invert().mul(mi.node.getWorldTransform())
  const entry=[key,Array.from(m.data)]
  if(rig)entry.push(palette(mi))
  parts.push(entry)
 }
 if(localRow&&ui){
  localRow[7]??=[]
  localRow[8]=[feet>=0&&feet<=2?round(feet):null,...ui.map(e=>{
   const text=String(e?.enabled&&e.element?.text||'').trim()
   return /^[\d :/|.-]{1,20}$/.test(text)?text:''
  })]
 }
 frame(rows,pending.splice(0))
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
  world.push(['',pos,[0,1,3,0,3,2,4,6,7,4,7,5,0,4,5,0,5,1,2,3,7,2,7,6,0,2,6,0,6,4,1,5,7,1,7,3],m.map(round),color,null,null,mat?.slice(0,64)||''])
  if(world.length>=3000)break
 }
 return world
}
function unityTick(){
 if(!room)return
 unityCamera()
 // The Unity bridge exposes the active automatic weapon's magazine. These
 // weapons do not send a separate SmartFox message for each round.
 const row=players.get(selfId)
 if(row&&typeof autoAmmo!=='undefined'){
  const current=autoAmmo
  if(current&&Number.isInteger(current.left)&&current.left>=0&&current.left<=9999){
   const fired=magazine?.weapon===current.weapon?magazine.left-current.left:0
   if(fired>0&&fired<=6)for(let i=0;i<fired;i++)shots.push(selfId)
   row[7]=[];row[8]=[0,String(current.left),'']
   magazine={weapon:current.weapon,left:current.left}
  }else{
   magazine=null
   row.length=7
  }
 }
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
  if(+a===7&&p.p?.mode==='SendSingleShot'&&(String(+p.u)!==selfId||performance.now()-lastSingle>400))shots.push(String(+p.u))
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
   try{
    if(room&&SFS.decode(data).p?.p?.mode==='SendSingleShot'){
     lastSingle=performance.now();shots.push(selfId||'local')
    }
   }catch{}
   return send.call(this,data)
  }
  sock.close=function(...args){closed=true;stop();return close.apply(this,args)}
  return sock
 }})
 setInterval(unityTick,100)
}else{
 setInterval(playcanvas,50)
}
addEventListener('pagehide',stop)
})()
;

