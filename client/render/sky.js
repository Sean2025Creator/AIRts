import {Color,MathUtils,Vector3,Vector4,PlaneGeometry,InstancedMesh,ShaderMaterial,Matrix4,AdditiveBlending} from 'three'

const palette=[
  [0,0xffc781,3.2,0xd9e6ff,0xf4af91,1.52,0xffdbac,0x5999c7,-.72,.33],
  [.23,0xffedcc,3.55,0xc4e6ff,0xffddad,1.53,0xc7e4e4,0x408fd0,-.54,1.13],
  [.45,0xffdb9a,3.92,0xbcdfff,0xffc291,1.36,0xffdfb9,0x5289bf,.87,.97],
  [.65,0xff8937,4.76,0xd3bbef,0xf99472,1.16,0xffa05d,0x633988,.42,.24],
  [.73,0xff5631,2.32,0xacb6ff,0xcf799b,1.1,0xe47577,0x342c74,.32,.17],
  [.81,0x979aff,1.06,0x97b7ff,0xe6879b,.98,0x8662a1,0x1c215c,-.27,.4],
  [1,0x9dbbff,1.39,0x829fe0,0xcb8a74,.73,0x466498,0x091635,-.42,.56]
].map(([at,sun,power,sky,ground,fill,haze,zenith,east,up])=>({
  at,power,fill,east,up,sun:new Color(sun),sky:new Color(sky),ground:new Color(ground),
  haze:new Color(haze),zenith:new Color(zenith)
}))

const periods=['卯时 · 晨曦','辰时 · 朝阳','午时 · 日中','申时 · 午后','酉时 · 落霞','戌时 · 暮色','子时 · 月夜']

export class EraTime{
  constructor(){this.phase=0;this.origin=0;this.at=0;this.duration=0}
  sample(now){
    const fraction=this.duration?MathUtils.clamp((now-this.at)/this.duration,0,1):1
    return fraction===1?this.phase:MathUtils.lerp(this.origin,this.phase,fraction)
  }
  advance({tick,start,era,players,leader},now=performance.now(),paused=false){
    const elapsed=Math.max(0,tick-start)
    const goal=Math.max(Math.min(1,elapsed/4500),leader||players<=2?1:players===3?.7:0)
    const reset=this.era!==era||this.start!==start||tick<this.tick
    if(reset){
      this.phase=goal
      this.duration=0
      this.paused=false
    }
    else if(tick>this.tick){
      this.origin=this.sample(now)
      this.at=now
      this.duration=Math.min(360,(tick-this.tick)*100)
      const rate=leader?1/65:players<=2?1/140:1/275
      this.phase=Math.max(this.phase,Math.min(goal,this.phase+(tick-this.tick)*rate))
    }
    if(paused&&!this.paused)this.frozen=this.sample(now)
    if(!paused&&this.paused){
      this.origin=this.frozen
      this.at=now
      this.duration=100
    }
    this.paused=paused
    this.start=start
    this.era=era
    this.tick=tick
    return this.phase
  }
}

export class Sky{
  constructor(view){
    this.time=new EraTime()
    this.label=document.getElementById('hour')
    this.uniforms={
      haze:{value:view.scene.fog.color},zenith:{value:new Color()},orbit:{value:new Vector3()},
      phase:{value:0},night:{value:0},projectionScale:{value:new Vector4()},fogRange:{value:new Vector4()},
      atlas:{value:0},paperDusk:{value:0}
    }
    this.lamps=new InstancedMesh(new PlaneGeometry(2,2),new ShaderMaterial({
      uniforms:this.uniforms,transparent:true,depthWrite:false,blending:AdditiveBlending,
      vertexShader:`
        varying vec2 local;
        varying float kind;
        void main(){
          kind=instanceMatrix[1][1];
          local=position.xy;
          vec4 center=viewMatrix*instanceMatrix[3];
          float size=instanceMatrix[0][0];
          if(kind<.5)center.xyz+=mat3(viewMatrix)*vec3(local.x,0.,-local.y)*size;
          else center.xy+=local*size;
          gl_Position=projectionMatrix*center;
        }`,
      fragmentShader:`
        uniform float night;
        varying float kind;
        varying vec2 local;
        void main(){
          float intensity=max(0.,1.-length(local));
          gl_FragColor=vec4(1.,.52,.16,night*intensity*intensity*mix(.26,.17,kind));
        }`
    }),2048)
    this.lamps.frustumCulled=false
    this.lamps.count=0
    this.matrix=new Matrix4()
    view.scene.add(this.lamps)
  }
  update(view,now){
    const {camera,scene,sun,ambient,shadowOffset,influence,span}=view
    const uniforms=this.uniforms
    const phase=this.time.paused?this.time.frozen:this.time.sample(now)
    const atlas=influence.resources?0:influence.uniforms.overview.value
    const disabled=influence.resources?1:atlas
    const light=influence.resources?.23:phase
    uniforms.paperDusk.value=influence.resources?0:.26*phase+.74*MathUtils.smoothstep(phase,.46,.98)
    document.documentElement.style.setProperty('--paper-dusk',uniforms.paperDusk.value.toFixed(3))
    document.documentElement.style.setProperty('--paper-brightness',(1-.16*uniforms.paperDusk.value).toFixed(3))
    const index=palette.findIndex(key=>key.at>=light)
    const from=palette[Math.max(0,index-1)],to=palette[index]
    const blend=index?MathUtils.smoothstep(light,from.at,to.at):0
    const period=periods[[.1,.3,.4,.56,.75,.876,1.01].findIndex(end=>phase<end)]
    if(this.label&&this.label.textContent!==period)this.label.textContent=period
    sun.color.lerpColors(from.sun,to.sun,blend)
    sun.intensity=MathUtils.lerp(from.power,to.power,blend)
    ambient.color.lerpColors(from.sky,to.sky,blend)
    ambient.groundColor.lerpColors(from.ground,to.ground,blend)
    ambient.intensity=MathUtils.lerp(from.fill,to.fill,blend)
    uniforms.haze.value.lerpColors(from.haze,to.haze,blend)
    scene.background.copy(uniforms.haze.value)
    uniforms.zenith.value.lerpColors(from.zenith,to.zenith,blend)
    shadowOffset.set(MathUtils.lerp(from.east,to.east,blend),MathUtils.lerp(from.up,to.up,blend),-1).normalize()
    uniforms.orbit.value.copy(shadowOffset)
    shadowOffset.multiplyScalar(156)
    const transform=camera.matrixWorld.elements
    uniforms.projectionScale.value.set(1/camera.projectionMatrix.elements[0],1/camera.projectionMatrix.elements[5],transform[5],transform[9])
    uniforms.fogRange.value.set(scene.fog.near,scene.fog.far,view.center.x*.0006,view.center.z*.0003)
    uniforms.atlas.value=atlas
    uniforms.phase.value=light
    uniforms.night.value=MathUtils.smoothstep(light,.69,.91)*(1-disabled)
    this.lamps.count=0
    if(uniforms.night.value>0&&span<160&&!view.overview){
      for(const kind of ['hq','town','barracks','tower','house','camp','range','stable','workshop']){
        const building=view.models[kind]
        if(!building)continue
        const data=building.instanceMatrix.array
        for(let slot=0;slot<building.count&&this.lamps.count<2046;slot++){
          const forming=building.geometry.attributes.assembly?.getX(slot)??1
          const fade=MathUtils.smoothstep(forming,.69,1)*(1-MathUtils.smoothstep(span,126,160))
          if(!fade)continue
          const offset=slot*16+12
          const large=kind==='hq'||kind==='town'
          const distance=large?4.2:2.5
          const east=data[offset],up=data[offset+1],south=data[offset+2]+distance
          this.lamps.setMatrixAt(this.lamps.count++,this.matrix.makeScale(distance*1.24*fade,0,1).setPosition(east,up+.23,south))
          for(const side of [-1,1])
            this.lamps.setMatrixAt(this.lamps.count++,this.matrix.makeScale((large?2.12:1.43)*fade,1,1).setPosition(east+side*distance*.68,up+(large?2.08:1.4),south))
        }
      }
      this.lamps.instanceMatrix.needsUpdate=true
    }
  }
}

export const skyShader=`
uniform vec3 haze,zenith,orbit;
uniform vec4 projectionScale,fogRange;
uniform float night,phase,atlas;
float skyHash(vec2 cell){
  vec3 seed=fract(cell.xyx*vec3(.1031,.1019,.0973));
  seed+=dot(seed,seed.yzx+33.33);
  return fract((seed.x+seed.y)*seed.z);
}
float mistNoise(vec2 point){
  vec2 cell=floor(point),local=fract(point);
  local=local*local*(3.-2.*local);
  return mix(mix(skyHash(cell),skyHash(cell+vec2(1.,0.)),local.x),
             mix(skyHash(cell+vec2(0.,1.)),skyHash(cell+1.),local.x),local.y);
}
vec3 horizon(vec2 screen){
  vec2 ray=(screen*2.-1.)*projectionScale.xy;
  ray.y=ray.y*projectionScale.z-projectionScale.w;
  float above=max(0.,ray.y);
  vec3 sky=mix(haze,zenith,smoothstep(-.075,.265,above));
  float sunAltitude=mix(.078,.46,smoothstep(.04,.22,phase)*(1.-smoothstep(.43,.65,phase)));
  sunAltitude-=smoothstep(.65,.765,phase)*.13;
  vec2 orb=vec2(orbit.x/(-orbit.z)*.65,mix(sunAltitude,.086,smoothstep(.8,.97,phase)));
  float radius=length(ray-orb);
  float strength=1.-smoothstep(.72,.78,phase)+smoothstep(.82,.98,phase);
  vec3 light=mix(vec3(1.,.49,.105),vec3(.39,.65,1.),night);
  sky+=light*strength*(.48*exp(-radius*8.)+1.04*exp(-radius*38.));
  vec2 stars=ray*123.;
  float star=step(.964,skyHash(floor(stars)))*(1.-smoothstep(.04,.24,length(fract(stars)-.5)));
  sky+=vec3(.79,.88,1.)*star*night*smoothstep(.02,.13,above);
  float moon=mistNoise(ray*116.)*.22+mistNoise(ray*48.)*.21;
  vec3 disc=mix(vec3(5.,2.4,.69),vec3(1.56,1.87,2.25)-moon,night);
  sky=mix(sky,disc,strength*(1.-smoothstep(.033,.035,radius)));
  vec2 wind=ray*vec2(3.,33.)+vec2(phase*4.,1.);
  float clouds=mistNoise(wind)*.56+mistNoise(wind*2.8)*.31+mistNoise(wind*7.)*.13;
  sky=mix(sky,mix(haze*1.54,zenith,.37),.57*smoothstep(.53,.83,clouds));
  for(int layer=0;layer<3;layer++){
    float band=float(layer);
    float offset=ray.x+fogRange.z*(.5+band)+band*13.;
    float ridge=mistNoise(vec2(offset*8.,band))*.066+mistNoise(vec2(offset*25.,band))*.033
               +mistNoise(vec2(offset*67.,band))*.009+mistNoise(vec2(offset*250.,band))*.004;
    float line=ridge-.054-band*.029;
    vec3 peak=mix(haze,mix(vec3(.078,.135,.168),vec3(.013,.024,.076),night),.51+.18*band);
    sky=mix(sky,peak,(1.-smoothstep(line-.002,line+.001,ray.y))*smoothstep(line-.09,line,ray.y));
  }
  return mix(haze,sky,smoothstep(-.1,-.03,ray.y));
}
`
