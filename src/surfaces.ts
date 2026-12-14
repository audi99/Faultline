import * as T from 'three'
import type { Site } from './structure'

// One texel per 36-unit block. Reflections use silhouettes of the generated
// district, so they don't need another render pass or a second set of meshes.
const side = 13
const blocks = new Uint8Array(side * side * 4)
const city = new T.DataTexture(blocks, side, side)
function offset(x: number, z: number) {
  return (x / 36 + 6 + (z / 36 + 6) * side) * 4
}
export function mapDistrict(sites: Site[]) {
  blocks.fill(0)
  for (const { x, z, n, floors, style } of sites)
    blocks.set([floors * 4, n, style, 255], offset(x, z))
  city.needsUpdate = true
}
export function removeReflection({ x, z }: Site) {
  blocks[offset(x, z)] = 0
  city.needsUpdate = true
}

// Tileable, mipmapped aggregate and streaks. Sample with local coordinates
// so material details stay attached while a piece rotates.
function weather() {
  let state = 2457
  const rand = () =>
    (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  const size = 256
  const grain = new Uint8Array(size * size * 4)
  const fields = [8, 32, 64].map((n) => {
    const grid = Float32Array.from({ length: n * n }, rand)
    const at = (x: number, y: number) => grid[(x % n) + (y % n) * n]
    return (u: number, v: number) => {
      const x = Math.floor(u * n),
        y = Math.floor(v * n)
      const a = u * n - x,
        b = v * n - y
      return (
        (at(x, y) * (1 - a) + at(x + 1, y) * a) * (1 - b) +
        (at(x, y + 1) * (1 - a) + at(x + 1, y + 1) * a) * b
      )
    }
  })
  for (let i = 0; i < size * size; i++) {
    const x = (i % size) / size,
      y = Math.floor(i / size) / size
    grain.set(
      [
        255 * rand(),
        255 * fields[0](x, y),
        255 * fields[1](x, y),
        255 * fields[2](x, y),
      ],
      i * 4,
    )
  }
  const t = new T.DataTexture(grain, size, size)
  t.wrapS = t.wrapT = T.RepeatWrapping
  t.magFilter = T.LinearFilter
  t.minFilter = T.LinearMipmapLinearFilter
  t.generateMipmaps = t.needsUpdate = true
  return t
}
export const surfaces = {
  cityBlocks: { value: city },
  weatherMap: { value: weather() },
}

export const surfaceFunctions = /* glsl */ `
uniform sampler2D cityBlocks;
uniform sampler2D weatherMap;
float cellSeed(vec2 p) {
  vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float seam(float d,float width,float aa) {
  return 1.-smoothstep(width-aa,width+aa,abs(d));
}
// Walk neighbouring blocks in the reflection direction. Stop at the first
// occupied facade. Roof and street hits have lower contrast than the sky.
vec3 cityReflection(vec3 p, vec3 ray) {
  vec3 sky=mix(vec3(.72,.77,.78),vec3(.13,.32,.56),smoothstep(.0,.6,ray.y));
  vec3 haze=mix(vec3(.065,.084,.102),sky,smoothstep(-.38,.12,ray.y));
  vec2 inv=1./(ray.xz+mix(vec2(-.0001),vec2(.0001),step(vec2(0.),ray.xz)));
  vec2 block=floor(p.xz/36.+.5);
  vec2 dir=sign(inv);
  vec2 edge=((block+.5*dir)*36.-p.xz)*inv;
  for(int i=0;i<4;i++){
    vec2 axis=edge.x<edge.y?vec2(1.,0.):vec2(0.,1.);
    block+=axis*dir;
    edge+=axis*36.*abs(inv);
    if(max(abs(block.x),abs(block.y))>6.)break;
    vec3 data=texelFetch(cityBlocks,ivec2(block+6.),0).rgb*255.;
    if(data.r<.5)continue;
    vec2 delta=block*36.-p.xz;
    vec2 a=delta*inv-abs(inv)*data.g*2.5;
    vec2 b=delta*inv+abs(inv)*data.g*2.5;
    float enter=max(a.x,a.y);
    float leave=min(b.x,b.y);
    if(enter>=leave)continue;
    float y=p.y+enter*ray.y;
    if(y<0.)break;
    if(y>data.r){
      if(p.y+leave*ray.y<data.r)return vec3(.27,.29,.30);
      continue;
    }
    vec2 hit=p.xz+enter*ray.xz;
    vec2 uv=vec2((a.x>a.y?hit.y:hit.x)/1.65,y*.25);
    float room=cellSeed(floor(uv));
    vec2 f=abs(fract(uv)-.5);
    float wall=smoothstep(.26,.33,f.y)+.4*smoothstep(.40,.49,f.x);
    vec3 facade=mix(vec3(.038,.069,.094)*(.7+.8*room),vec3(.26,.24,.21),wall);
    facade*=mix(.52,1.45,step(0.,a.x>a.y?ray.x:-ray.z));
    return mix(facade,haze,smoothstep(24.,140.,enter)*.74);
  }
  return haze;
}
`
export const finishSurface = /* glsl */ `
#include <color_fragment>
float seed=meta.y;
vec2 f=faceUV;
float kind=floor(meta.x+.5);
vec3 tint=diffuseColor.rgb;
bool distant=kind>6.5;
if(distant){
  vec2 cell=f*meta.zw;
  f=fract(cell);
  seed=cellSeed(floor(cell)+seed);
  kind=3.;
  if(abs(f.x-.5)>.445||abs(f.y-.5)>.32){
    kind=0.;tint=mix(tint,vec3(.38,.36,.32),.46);
  }
  if(topFace>.5){kind=4.;tint=vec3(.18);}
}
vec2 aa=clamp(fwidth(faceUV)*(distant?meta.zw:vec2(1.))*.55,vec2(.0001),vec2(.12));
vec3 faceNormal=inverseTransformDirection(normalize(vNormal),viewMatrix);
vec3 eye=normalize(cameraPosition-location);
vec4 patina=texture2D(weatherMap,faceUV*vec2(1.,.45)+seed);
float grain=dot(patina-.5,vec4(.25,.14,.18,.12));
if(integrity){
  float load=distant?.2:meta.w;
  tint=load<0.?vec3(.12):mix(vec3(.025,.66,.47),vec3(1.,.065,.005),smoothstep(.42,1.,load));
  totalEmissiveRadiance+=tint*.28;
}else if(kind==3.){
  float pane=floor(f.x*3.);
  float r=fract(seed*3.51+pane*.31);
  vec2 edge=min(f,1.-f);
  float border=min(edge.x*1.7,edge.y);
  float line=abs(fract(f.x*3.)-.5);
  float frame=max(seam(.5-line,.019,3.*aa.x),seam(f.y-.76,.012,aa.y));
  frame=max(frame,seam(border,.032,aa.y));
  vec3 ray=reflect(-eye,faceNormal);
  ray.y+=.009*(r-.5)+.004*(f.y-.5);
  float grazing=1.-abs(dot(eye,faceNormal));
  vec3 reflected=distant?vec3(.21,.31,.40):cityReflection(location,ray);
  float sky=smoothstep(0.,35.,location.y);
  float shade= .55+.45*smoothstep(0.,.09,border);
  // Recessed blinds, ceiling strips and dark partitions behind the glazing.
  vec2 room=f+vec2(dot(eye,cross(vec3(0.,1.,0.),faceNormal))*.17,-eye.y*.35);
  float blind=step(.52,r)*smoothstep(.98-r*.67,1.-r*.67,f.y);
  float slats=.85+.15*cos(138.*f.y)*(1.-smoothstep(.01,.04,aa.y));
  float lit=step(.92,seed)*step(.1,r);
  vec3 bulb=mix(vec3(1.,.42,.12),vec3(.7,.76,.69),step(.965,seed));
  vec3 interior=mix(vec3(.016,.023,.029),bulb*.42,lit);
  interior*=.48+.52*smoothstep(.0,.08,abs(fract(room.x*2.)-.5));
  interior+=bulb*lit*seam(room.y-.66,.016,aa.y)*step(.18,fract(room.x*2.));
  interior=mix(interior,vec3(.13,.122,.10)*slats*(.7+lit*2.),blind*.85);
  tint=vec3(.009,.013,.016);
  vec3 glass=interior+reflected*mix(mix(vec3(.28,.48,.63),tint,.25),vec3(.9),pow(grazing,3.))*(.63+.5*r);
  glass*=shade*mix(.52,1.,sky);
  if(meta.w<0.&&!distant){
    // Fine spoke cracks travel with each detached panel.
    vec2 v=(f-vec2(.18+.64*seed,.2+.59*fract(seed*31.)))*vec2(1.7,1.);
    float radius=length(v);
    float spoke=atan(v.y,v.x)+seed*6.+.10*patina.a;
    float crack=abs(sin(5.*spoke))*radius;
    float split=(1.-smoothstep(.004,.012+aa.y,crack))*(1.-smoothstep(.16,.74,radius));
    glass=glass*.54+split*vec3(.29,.35,.38);
  }
  totalEmissiveRadiance+=glass*(1.-frame);
  tint=mix(tint,vec3(.027,.036,.042),frame);
  if(meta.z==1.&&!distant&&abs(fract(f.x*2.)-.5)>.35){
    float row=floor(f.y*22.);
    vec2 brick=vec2(f.x*18.+.5*mod(row,2.),f.y*22.);
    tint=vec3(.26,.09,.047)*(.68+.5*cellSeed(floor(brick))+.3*grain);
    tint+=.052*seam(fract(brick.y)-.5,.045,.028)*(1.-smoothstep(.005,.022,aa.y));
    totalEmissiveRadiance=vec3(0.);
  }
}else{
  tint*=.90+.13*seed+grain;
  vec2 edge=min(f,1.-f);
  if(kind==0.){
    tint*=.66+.34*smoothstep(0.,.15,edge.x);
    tint*=.74+.26*smoothstep(.0,.14,edge.y);
    tint*=1.-.46*seam(f.y-.94,.006,aa.y);
  }
  if(kind==1.||kind==2.){
    tint*=.44+.56*smoothstep(.0,.32,1.-f.y);
    tint*=.72+.28*smoothstep(.0,.06,edge.x);
    tint*=1.-.52*seam(abs(f.y-.5)-.41,.025,aa.y);
    tint+=.055*seam(f.y-.14,.011,aa.y);
  }
  if(kind==4.){
    tint*=.76+.24*smoothstep(.0,.065,min(edge.x,edge.y));
    tint*=.8+.2*max(0.,faceNormal.y);
  }
  if(kind==5.){
    if(topFace>.5){
      vec2 fan=vec2(fract(2.*f.x)-.5,f.y-.5);
      float d=length(fan);
      float grille=.18+.16*cos(95.*d)*(1.-smoothstep(.005,.033,aa.x));
      tint*=mix(grille,1.,smoothstep(.33,.37,d));
      tint+=.075*seam(d-.37,.016,aa.y);
    }else{
      tint*=.6+.34*cos(63.*f.y)*(1.-smoothstep(.02,.055,aa.y));
      tint*=.68+.32*smoothstep(.01,.045,edge.x);
    }
  }
  if(meta.w<0.&&!distant){
    float chipped=1.-smoothstep(.0,.075,min(edge.x,edge.y)+grain*.16);
    tint=mix(tint,vec3(.32,.275,.22)*(1.+grain*2.),chipped*.78);
  }
}
if(!integrity)tint*=mix(.56,1.,smoothstep(0.,24.,location.y));
diffuseColor.rgb=tint;
`
