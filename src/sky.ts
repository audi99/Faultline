import * as T from 'three'
import { surfaces } from './surfaces'

export const sunlight = new T.Vector3(-86, 65, 57)
export const horizon = new T.Color(0xc6d5dd)

// An infinitely distant dome with a perspective cloud layer. Draw last so
// opaque buildings and streets reject sky pixels before the texture reads.
export function sky() {
  const dome = new T.Mesh(
    new T.SphereGeometry(1, 32, 16),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      uniforms: {
        weatherMap: surfaces.weatherMap,
        sunDir: { value: sunlight.clone().normalize() },
        haze: { value: horizon },
      },
      vertexShader: `
        varying vec3 direction;
        void main(){
          direction=position;
          gl_Position=(projectionMatrix*vec4(mat3(viewMatrix)*position,1.)).xyww;
        }`,
      fragmentShader: `
        uniform sampler2D weatherMap;
        uniform vec3 sunDir, haze;
        varying vec3 direction;
        // Layer silhouettes in the haze beyond the playable district.
        float skyline(float az, float count, float y) {
          float block = az*count;
          float h = fract(sin(floor(block)*18.72)*3267.);
          float roof = .006+.081*h*h - .015*step(.35,abs(fract(block)-.5));
          return 1.-smoothstep(roof-.001,roof+.001,y);
        }
        void main(){
          vec3 d=normalize(direction);
          float y=max(0.,d.y);
          float light=max(0.,dot(d,sunDir));
          vec3 sky=mix(haze,vec3(.066,.22,.43),1.-exp(-4.9*y));
          vec2 uv=d.xz/(y+.065)*vec2(.093,.17);
          vec4 a=texture2D(weatherMap,uv);
          vec4 b=texture2D(weatherMap,uv*2.15);
          float cloud=dot(a.gba,vec3(.56,.15,.06))+dot(b.gba,vec3(.17,.04,.02));
          sky=mix(sky,mix(vec3(.55,.63,.69),vec3(1.,.97,.91),smoothstep(.49,.8,cloud)),
            smoothstep(.46,.75,cloud)*smoothstep(.01,.14,y)*.86);
          sky+=vec3(.47,.29,.14)*pow(light,6.)+vec3(1.,.72,.44)*(pow(light,160.)+smoothstep(.99985,.99996,light));
          float az=atan(d.z,d.x)/6.2831853+.5;
          float outline=skyline(az,163.,y)*.09+skyline(az,245.,y+.02)*.12;
          sky=mix(sky,vec3(.17,.24,.33),outline*smoothstep(-.06,.0,d.y));
          gl_FragColor=vec4(sky,1.);
          #include <colorspace_fragment>
        }`,
    }),
  )
  dome.frustumCulled = false
  dome.renderOrder = 10
  return dome
}
