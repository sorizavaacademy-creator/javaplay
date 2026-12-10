// 3D 손: three.js + WebXR generic-hand(MIT). 보드 좌표(px, 아래로 +y)를 그대로 월드 좌표로 씀(y만 뒤집음)
import * as THREE from 'three';
import {GLTFLoader} from './GLTFLoader.js';
import {LEFT,RIGHT} from './handdata.js';
const b64=s=>{const b=atob(s),u=new Uint8Array(b.length);for(let i=0;i<b.length;i++)u[i]=b.charCodeAt(i);return u.buffer};
export const FINGERS=['thumb','index','middle','ring','pinky'];
const CH={thumb:['thumb-metacarpal','thumb-phalanx-proximal','thumb-phalanx-distal','thumb-tip'],
 index:['index-finger-metacarpal','index-finger-phalanx-proximal','index-finger-phalanx-intermediate','index-finger-phalanx-distal','index-finger-tip'],
 middle:['middle-finger-metacarpal','middle-finger-phalanx-proximal','middle-finger-phalanx-intermediate','middle-finger-phalanx-distal','middle-finger-tip'],
 ring:['ring-finger-metacarpal','ring-finger-phalanx-proximal','ring-finger-phalanx-intermediate','ring-finger-phalanx-distal','ring-finger-tip'],
 pinky:['pinky-finger-metacarpal','pinky-finger-phalanx-proximal','pinky-finger-phalanx-intermediate','pinky-finger-phalanx-distal','pinky-finger-tip']};
const V=(...a)=>new THREE.Vector3(...a);
export async function createHands(canvas,W,H,opts={}){
  const renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true,preserveDrawingBuffer:true});
  renderer.setPixelRatio(Math.min(2,window.devicePixelRatio||1));
  renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.05;
  const scene=new THREE.Scene();
  const cam=new THREE.OrthographicCamera(0,W,0,-H,-2000,2000);cam.position.set(0,0,1000);cam.lookAt(0,0,0);
  scene.add(new THREE.HemisphereLight(0xffffff,0xf2c7b0,1.6));
  const sun=new THREE.DirectionalLight(0xffffff,2.2);sun.position.set(-300,500,900);scene.add(sun);
  const rim=new THREE.DirectionalLight(0xffe2d0,0.8);rim.position.set(400,-300,300);scene.add(rim);
  const skin=new THREE.MeshStandardMaterial({color:opts.skin||0xffc4a0,roughness:.55,metalness:0,emissive:0x5a1e08,emissiveIntensity:.08,transparent:true});
  const loader=new GLTFLoader();
  const hands={};
  for(const side of ['L','R']){
    const g=await loader.parseAsync(b64(side==='L'?LEFT:RIGHT),'');
    const model=g.scene;let mesh;model.traverse(o=>{if(o.isSkinnedMesh){mesh=o;o.material=skin;o.frustumCulled=false}});
    { // 통통하게: 법선 방향으로 살짝 부풀림
      const pos=mesh.geometry.attributes.position,nor=mesh.geometry.attributes.normal,k=opts.puff??0.0032;
      for(let i=0;i<pos.count;i++)pos.setXYZ(i,pos.getX(i)+nor.getX(i)*k,pos.getY(i)+nor.getY(i)*k,pos.getZ(i)+nor.getZ(i)*k);
      pos.needsUpdate=true;mesh.geometry.computeBoundingSphere();
    }
    model.updateMatrixWorld(true);
    const bone={};model.traverse(o=>{if(o.isBone)bone[o.name]=o});
    // WebXR 손은 관절이 평평하게 붙어 있음 → 손가락 사슬로 다시 연결(월드 위치 유지)
    for(const f in CH){let par=bone['wrist'];for(const n of CH[f]){par.attach(bone[n]);par=bone[n]}}
    model.updateMatrixWorld(true);
    { // 니트 소매: 손목 뒤쪽에 골지 원통
      const wr=V();bone['wrist'].getWorldPosition(wr);const ft=V();bone['middle-finger-tip'].getWorldPosition(ft);const dir=ft.clone().sub(wr).normalize();
      const geo=new THREE.CylinderGeometry(0.036,0.04,0.075,64,6,true);const p=geo.attributes.position;
      for(let i=0;i<p.count;i++){const x=p.getX(i),z=p.getZ(i),a=Math.atan2(z,x),r=Math.hypot(x,z)*(1+0.045*Math.max(0,Math.cos(a*22)));p.setX(i,Math.cos(a)*r);p.setZ(i,Math.sin(a)*r)}
      geo.computeVertexNormals();
      const cuff=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:opts.sleeve||0x8e9cf7,roughness:.95,side:THREE.DoubleSide}));
      const cap=new THREE.Mesh(new THREE.TorusGeometry(0.039,0.007,12,64),new THREE.MeshStandardMaterial({color:opts.sleeve||0x8e9cf7,roughness:.95}));
      const g2=new THREE.Group();g2.add(cuff);cap.position.y=0.0375;cap.rotation.x=Math.PI/2;g2.add(cap);
      g2.quaternion.setFromUnitVectors(V(0,1,0),dir);g2.position.copy(wr).addScaledVector(dir,-0.012);
      model.add(g2);g2.updateMatrixWorld(true);bone['wrist'].attach(g2);
    }
    const wp=n=>{const p=V();bone[n].getWorldPosition(p);return p};
    // 모델 기준 축: f=손가락 방향, l=검지→새끼, p=손바닥 쪽(엄지가 있는 쪽)
    const f=wp('middle-finger-tip').sub(wp('wrist')).normalize();
    const l=wp('pinky-finger-phalanx-proximal').sub(wp('index-finger-phalanx-proximal'));l.sub(f.clone().multiplyScalar(l.dot(f))).normalize();
    let n=V().crossVectors(l,f).normalize();
    const th=wp('thumb-tip').sub(wp('index-finger-phalanx-proximal'));const thumbOnN=th.dot(n)>0;
    // 원하는 월드 축: f→+Y, l→(왼손 -X, 오른손 +X), 손바닥→-Z(손등이 화면 쪽)
    const lw=V(side==='L'?-1:1,0,0),fw=V(0,1,0),nw=V().crossVectors(lw,fw);
    const Mm=new THREE.Matrix4().makeBasis(l,f,n),Mw=new THREE.Matrix4().makeBasis(lw,fw,nw);
    const R=Mw.clone().multiply(Mm.clone().invert());
    const holder=new THREE.Group();const inner=new THREE.Group();inner.add(model);
    inner.quaternion.setFromRotationMatrix(R);
    // 엄지가 화면 쪽으로 오면(손바닥이 보이면) Y축 기준 뒤집기 대신 Z 반전은 불가 → 경고만
    holder.add(inner);scene.add(holder);
    const S=opts.scale||1650;holder.scale.setScalar(S);
    const rest={};for(const k in bone)rest[k]=bone[k].quaternion.clone();
    hands[side]={holder,inner,model,bone,rest,thumbOnN,nw:nw.clone()};
  }
  return {renderer,scene,cam,hands,THREE,bone:CH};
}

// ---------- 자세 ----------
const _q=new THREE.Quaternion(),_q2=new THREE.Quaternion(),_v=new THREE.Vector3(),_v2=new THREE.Vector3();
function rotWorld(b,axis,ang){ // 뼈를 월드 축 기준으로 회전
  b.parent.updateMatrixWorld(true);
  b.parent.getWorldQuaternion(_q);
  const R=_q2.setFromAxisAngle(axis,ang);
  const inv=_q.clone().invert();
  b.quaternion.premultiply(inv.clone().multiply(R).multiply(_q));
  b.updateMatrixWorld(true);
}
function wpos(b){return b.getWorldPosition(new THREE.Vector3())}
export function makePoser(H){
  const {hands}=H;const DOWN=new THREE.Vector3(0,0,-1);
  function curl(hand,finger,angs){ // angs: [근위, 중위, 원위] 각도(라디안)
    const ch=CH[finger].map(n=>hand.bone[n]);
    const joints=finger==='thumb'?[ch[1],ch[2]]:[ch[1],ch[2],ch[3]];
    joints.forEach((b,i)=>{const a=angs[i]||0;if(!a)return;
      const child=finger==='thumb'?[ch[2],ch[3]][i]:[ch[2],ch[3],ch[4]][i];
      const d=wpos(child).sub(wpos(b)).normalize();
      const axis=new THREE.Vector3().crossVectors(d,DOWN).normalize();
      rotWorld(b,axis,a)});
  }
  function yaw(hand,finger,ang){const ch=CH[finger];const b=hand.bone[finger==='thumb'?ch[0]:ch[1]];rotWorld(b,new THREE.Vector3(0,0,1),ang)}
  function tip(hand,finger){return wpos(hand.bone[CH[finger][CH[finger].length-1]])}
  const REST_CURL={index:[.32,.42,.26],middle:[.32,.42,.26],ring:[.32,.42,.26],pinky:[.32,.42,.26],thumb:[.25,.3]};
  const PRESS_CURL={index:[.15,.25,.15],middle:[.15,.25,.15],ring:[.15,.25,.15],pinky:[.15,.25,.15],thumb:[.1,.15]};
  let HOME=null;const fit={};
  function setHome(h){HOME=h;for(const k in fit)delete fit[k]}
  function reset(h){for(const k in h.rest)h.bone[k].quaternion.copy(h.rest[k]);h.holder.position.set(0,0,0);h.holder.rotation.set(0,0,0);h.holder.updateMatrixWorld(true)}
  // 손 위치: 쉬는 자세 손끝이 각 손가락의 기본 자리(home)에 가장 잘 맞도록 회전+이동(한 번 계산해 고정)
  function place(side){
    const h=hands[side];reset(h);for(const f of FINGERS)curl(h,f,REST_CURL[f]);
    const P=[],Q=[];for(const f of FINGERS){const t=tip(h,f);P.push([t.x,t.y]);Q.push([HOME[side][f][0],-HOME[side][f][1]])}
    const pc=[0,0],qc=[0,0];P.forEach(p=>{pc[0]+=p[0]/5;pc[1]+=p[1]/5});Q.forEach(q=>{qc[0]+=q[0]/5;qc[1]+=q[1]/5});
    let a=0,b=0;P.forEach((p,i)=>{const x=p[0]-pc[0],y=p[1]-pc[1],u=Q[i][0]-qc[0],v=Q[i][1]-qc[1];a+=x*u+y*v;b+=x*v-y*u});
    const th=Math.atan2(b,a),c=Math.cos(th),sn=Math.sin(th);
    return {th,tx:qc[0]-(c*pc[0]-sn*pc[1]),ty:qc[1]-(sn*pc[0]+c*pc[1])};
  }
  // 손끝을 목표에 맞춤: (굽힘 정도, 좌우 각도) 두 값을 탐색해 손끝 오차가 가장 작은 자세를 고름 — 손가락 길이는 그대로
  function aim(h,f,tg){
    const names=CH[f],R=REST_CURL[f],sum0=R.reduce((s,x)=>s+x,0);
    const saved=names.map(n=>h.bone[n].quaternion.clone());
    const apply=(c,y)=>{names.forEach((n,i)=>h.bone[n].quaternion.copy(saved[i]));h.holder.updateMatrixWorld(true);
      curl(h,f,R.map(x=>x/sum0*c));yaw(h,f,y);const t=tip(h,f);return Math.hypot(t.x-tg.x,t.y-tg.y)+Math.abs(c-sum0)*2};
    let best=[sum0,0],be=Infinity;
    const Y=f==='thumb'?1.4:.8;for(let c=0;c<=3.2;c+=.2)for(let y=-Y;y<=Y;y+=.08){const e=apply(c,y);if(e<be){be=e;best=[c,y]}}
    let dc=.1,dy=.04;
    for(let r=0;r<6;r++){const [c0,y0]=best;for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){const c=Math.max(0,c0+i*dc/2),y=y0+j*dy/2;const e=apply(c,y);if(e<be){be=e;best=[c,y]}}dc/=2;dy/=2}
    apply(best[0],best[1]);
  }
  function pose(side,press){
    const h=hands[side];if(!HOME)return;
    if(!fit[side])fit[side]=place(side);
    const F=fit[side];let sx=0,sy=0;const ks=Object.keys(press);
    // 손은 제자리. 손가락만으로 닿지 않는 키일 때만 모자란 만큼 손을 살짝 밀어 줌
    for(let pass=0;pass<3;pass++){
      reset(h);h.holder.rotation.set(0,0,F.th);h.holder.position.set(F.tx+sx,F.ty+sy,0);h.holder.updateMatrixWorld(true);
      let rx=0,ry=0;
      for(const f of FINGERS){const p=press[f]||HOME[side][f];aim(h,f,new THREE.Vector3(p[0],-p[1],0));if(press[f]){const q=tip(h,f);rx+=p[0]-q.x;ry+=-p[1]-q.y}}
      if(!ks.length)break;rx/=ks.length;ry/=ks.length;if(Math.hypot(rx,ry)<1.5)break;sx+=rx;sy+=ry;
    }
  }
  return {pose,setHome};
}
