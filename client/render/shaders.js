import {skyShader} from './sky.js'

const noiseShader=`
float hash(vec2 cell){
  vec3 spread=fract(cell.xyx*vec3(.1031,.103,.0973));
  spread+=dot(spread,spread.yzx+33.33);
  return fract((spread.x+spread.y)*spread.z);
}
float noiseAt(vec2 point){
  vec2 base=floor(point),blend=fract(point);
  blend=blend*blend*(3.-2.*blend);
  return mix(mix(hash(base),hash(base+vec2(1,0)),blend.x),
    mix(hash(base+vec2(0,1)),hash(base+1.),blend.x),blend.y);
}
`

export const surfaceVertex=`
attribute vec3 current;
varying vec3 world;
varying vec3 flow;
void main(){
  world=position;
  flow=current;
  gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
}`

export const surfaceFragment=`
uniform vec3 haze,zenith,orbit;
uniform float night,phase,riverFade;
uniform float clock,nearPlane,farPlane,mirrorWeight,seaLevel,detail;
uniform sampler2D background,depthImage,reflection;
uniform mat4 mirrorMatrix;
uniform vec2 texel;
uniform vec4 ripples[8];
varying vec3 world;
varying vec3 flow;

${noiseShader}
float rangeAt(float depth){
  return nearPlane*farPlane/(farPlane-depth*(farPlane-nearPlane));
}
void main(){
  vec2 screen=gl_FragCoord.xy*texel;
  float depth=texture2D(depthImage,screen).r;
  float path=rangeAt(depth)-rangeAt(gl_FragCoord.z);
  if(depth<.99999&&path<.004)discard;

  vec3 eye=normalize(cameraPosition-world);
  float rim=smoothstep(3.25,4.55,flow.z);
  float thickness=max(0.,path*eye.y);
  float distanceFade=smoothstep(65.,330.,rangeAt(gl_FragCoord.z));
  vec2 direction=flow.xy;
  vec2 point=world.xz-direction*clock*.66;
  float coarse=noiseAt(point*.31);
  float wave=noiseAt(point*vec2(1.33,2.62)+coarse*2.13+clock*.32);
  float fine=noiseAt(point*vec2(3.22,6.4)+wave*1.17-clock*.43);
  vec2 slope=vec2(coarse+wave-1.,fine+wave-1.)*vec2(.048,.059);
  float pulse=0.;
  if(detail>.5){
    for(int index=0;index<8;index++){
      vec4 drop=ripples[index];
      float age=clock-drop.z;
      if(drop.w<=0.||age>2.)continue;
      vec2 delta=world.xz-drop.xy;
      float radius=length(delta);
      float offset=radius-age*3.;
      float strength=drop.w*exp(-age*2.-offset*offset*2.);
      slope+=delta/max(radius,.001)*sin(9.*offset)*strength;
      pulse+=strength;
    }
  }
  slope*=1.-distanceFade;
  vec3 normalAt=normalize(vec3(slope.x,1.,slope.y));
  float fresnel=pow(1.-max(0.,dot(eye,normalAt)),3.);
  float shore=1.-smoothstep(.025,.32,thickness);
  vec2 bend=slope*min(.055,.021*thickness)*detail;
  vec2 shift=clamp(screen-bend,.001,.999);
  if(texture2D(depthImage,shift).r<gl_FragCoord.z)shift=screen;
  vec3 bed=texture2D(background,shift).rgb;
  vec3 deep=mix(vec3(.033,.203,.221),vec3(.048,.266,.265),coarse);
  vec3 transmission=exp(-thickness*vec3(1.21,.88,.87));
  vec3 lagoon=mix(deep,bed*vec3(.86,1.11,1.16)+vec3(.008,.064,.078),transmission);
  if(detail>.05){
    vec2 caustic=world.xz*2.7+slope*1.35;
    float ribbons=sin(caustic.x+wave*3.6+clock*.65)+sin(caustic.y*.86+fine*1.7-clock*.56);
    float light=pow(1.-smoothstep(.015,.29,abs(ribbons)),2.);
    lagoon+=vec3(.045,.071,.058)*light*detail*exp(-1.12*thickness)*(.18+.82*rim);
  }
  vec3 reflected=mix(zenith,haze,clamp(1.-eye.y,0.,1.));
  if(mirrorWeight>0.){
    vec4 projection=mirrorMatrix*vec4(world,1.);
    vec2 mirrorUV=.5+.5*projection.xy/projection.w+bend*1.43;
    float border=min(min(mirrorUV.x,mirrorUV.y),min(1.-mirrorUV.x,1.-mirrorUV.y));
    float valid=smoothstep(.0,.05,border)*(1.-smoothstep(1.,4.,abs(world.y-seaLevel)));
    reflected=mix(reflected,texture2D(reflection,clamp(mirrorUV,.001,.999)).rgb,mirrorWeight*valid);
  }
  vec3 water=mix(lagoon,reflected*vec3(.72,.88,.94),min(.74,.066+.67*fresnel+.021*wave));
  float specular=pow(max(0.,dot(reflect(-eye,normalAt),orbit)),96.);
  float glint=exp(-36.*abs(eye.x+orbit.x*.65+slope.y*.91))*(.08+wave*wave);
  water*=mix(vec3(1.),vec3(.22,.3,.52),night);
  vec3 shine=mix(vec3(1.5,.77,.19),vec3(.47,.71,1.),night);
  water+=shine*(.115*specular+.042*glint+.004*pow(fine,12.))*detail;
  float foamNoise=noiseAt(point*vec2(1.76,3.18)+vec2(wave,-fine));
  float foam=rim*shore*smoothstep(.40,.78,.55*wave+.45*foamNoise);
  water+=vec3(.46,.58,.55)*min(.57,.54*foam+.68*pulse);
  vec3 farWater=vec3(.103,.355,.397);
  float mist=smoothstep(.143,.31,rangeAt(gl_FragCoord.z)/farPlane);
  water=mix(mix(water,farWater*(1.-.54*night),distanceFade),haze,mist);
  gl_FragColor=vec4(mix(water,texture2D(background,screen).rgb,riverFade),1.);
}`

export const screenVertex=`
varying vec2 coord;
void main(){
  coord=uv;
  gl_Position=vec4(position.xy,0.,1.);
}`

export const glowFragment=`
uniform sampler2D source;
uniform vec2 texel;
varying vec2 coord;
void main(){
  vec3 halo=vec3(0.);
  for(int row=-1;row<=1;row++)for(int col=-1;col<=1;col++){
    vec3 sampleLight=textureLod(source,coord+vec2(float(col),float(row))*texel*1.45,0.).rgb;
    float bright=dot(sampleLight,vec3(.2126,.7152,.0722));
    float bloom=smoothstep(.7,1.45,bright);
    halo+=sampleLight*bloom*(.34+.66*smoothstep(1.45,3.2,bright));
  }
  gl_FragColor=vec4(halo/9.,1.);
}`

export const blurFragment=`
uniform sampler2D image;
uniform vec2 axis;
varying vec2 coord;
void main(){
  vec2 shift=axis/vec2(textureSize(image,0));
  vec3 light=.227027*texture2D(image,coord).rgb;
  light+=.316216*(texture2D(image,coord+1.384615*shift).rgb+texture2D(image,coord-1.384615*shift).rgb);
  light+=.070270*(texture2D(image,coord+3.230769*shift).rgb+texture2D(image,coord-3.230769*shift).rgb);
  gl_FragColor=vec4(light,1.);
}`

export const occlusionFragment=`
uniform sampler2D depthImage;
uniform float nearPlane,farPlane;
uniform vec2 texel;
varying vec2 coord;
float distanceAt(vec2 point){
  return nearPlane/(farPlane-texture2D(depthImage,point).r*(farPlane-nearPlane));
}
void main(){
  float depth=distanceAt(coord);
  float shadow=0.;
  for(int ray=0;ray<12;ray++){
    float angle=float(ray)*2.39996;
    vec2 offset=texel*vec2(cos(angle),sin(angle))*(2.3+float(ray)*1.46);
    float delta=(depth-distanceAt(coord+offset))/depth;
    shadow+=smoothstep(.0015,.021,delta)*(1.-smoothstep(.05,.18,delta));
  }
  gl_FragColor=vec4(shadow/12.,depth,0.,1.);
}`

export const finishFragment=`
${skyShader}
uniform sampler2D contact;
uniform sampler2D source,depthImage,waterImage,halo,inkImage,paperMap,mapPaperMap;
uniform float fluidGain;
uniform float inkGain;
uniform vec2 shake;
uniform vec2 texel;
uniform float detail,nearPlane,farPlane,glowGain,shading;
varying vec2 coord;
float rangeAt(vec2 point){
  return nearPlane*farPlane/(farPlane-texture2D(depthImage,point).r*(farPlane-nearPlane));
}
vec3 sampleAt(vec2 point){
  vec4 water=texture2D(waterImage,point);
  return mix(texture2D(source,point).rgb,water.rgb,step(.25,water.a));
}
void main(){
  vec4 layer=texture2D(waterImage,coord+shake);
  vec4 baseLayer=texture2D(source,coord+shake);
  if(layer.a<.25&&baseLayer.a>.48&&baseLayer.a<.52){
    float fog=smoothstep(fogRange.x*.83,fogRange.y*.87,rangeAt(coord+shake));
    if(projectionScale.w>=.52||fog<.01){
      gl_FragColor=vec4(mix(baseLayer.rgb,haze,fog),1.);
      #include <colorspace_fragment>
      return;
    }
  }
  vec3 color=sampleAt(coord+shake);
  bool solidInk=dot(color,color)<.000001;
  float depth=rangeAt(coord+shake);
  vec2 horizontal=vec2(texel.x,0.),vertical=vec2(0.,texel.y);
  if(detail>.05){
    float occlusion=0.;
    float weight=.001;
    for(int tap=0;tap<5;tap++){
      vec2 offset=tap==0?vec2(0.):vec2(cos(float(tap)*1.5708),sin(float(tap)*1.5708))*texel*2.4;
      vec2 data=textureLod(contact,coord+shake+offset,0.).rg;
      float proximity=1./(1.+abs(data.g*farPlane/depth-1.)*83.);
      occlusion+=data.r*proximity;
      weight+=proximity;
    }
    color*=1.-min(.54,.79*occlusion/weight)*detail;
    vec3 neighbor=(sampleAt(coord+horizontal)+sampleAt(coord-horizontal)+sampleAt(coord+vertical)+sampleAt(coord-vertical))*.25;
    color=mix(color,neighbor,.40*smoothstep(.035,.4,length(color-neighbor)));
  }
  if(glowGain>0.)color+=texture2D(halo,coord+shake).rgb*glowGain;
  float atmosphere=smoothstep(fogRange.x*1.68,fogRange.y,depth);
  if(atmosphere>0.&&shading>.99&&projectionScale.w<.52){
    float horizonFade=layer.a<.5?1.:
      smoothstep(-.085,-.02,(coord.y*2.-1.)*projectionScale.y*projectionScale.z-projectionScale.w);
    color=mix(color,horizon(coord+shake),atmosphere*horizonFade);
  }
  float sunlight=dot(color,vec3(.213,.715,.072));
  vec3 tint=mix(vec3(.85,.94,1.12),vec3(1.07,1.02,.97),smoothstep(.09,.68,sunlight));
  vec3 exposed=max(vec3(0.),color*tint);
  vec3 graded=clamp((exposed*(2.51*exposed+.03))/(exposed*(2.43*exposed+.59)+.14),0.,1.);
  float luminance=dot(graded,vec3(.2126,.7152,.0722));
  float paper=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
  vec3 wash=mix(vec3(.022,.059,.062),vec3(.965,.907,.743),luminance);
  float contour=abs(rangeAt(coord+horizontal)+rangeAt(coord-horizontal)-2.*depth);
  contour+=abs(rangeAt(coord+vertical)+rangeAt(coord-vertical)-2.*depth);
  float calligraphy=smoothstep(.012,.097,contour/depth);
  graded=mix(graded,wash,.057+.036*luminance);
  graded=mix(graded,vec3(.009,.015,.017),calligraphy*(.13+.09*detail)*(1.-atmosphere));
  graded+=vec3(.016,.018,.011)+(paper-.5)*.018;
  vec3 finalColor=mix(clamp(color,0.,1.),graded,shading);
  if(atlas>0.){
    float flecks=mistNoise(gl_FragCoord.xy*vec2(.14,.86));
    vec3 paperTone=texture2D(paperMap,coord*vec2(2.05,1.62)).rgb;
    paperTone=mix(paperTone,texture2D(mapPaperMap,coord).rgb,.28);
    float grain=dot(paperTone,vec3(.24,.61,.15));
    finalColor=mix(finalColor,max(vec3(.018),finalColor+vec3(.78,.67,.45)-1.),atlas*.42);
    finalColor*=1.+atlas*(.082*(paper-.5)+.071*(flecks-.5)+.08*(grain-.5));
  }
  if(inkGain>0.||fluidGain>0.){
    vec3 pool=texture2D(inkImage,coord+shake).rgb;
    float amount=pool.r+paper*.045;
    float washEdge=smoothstep(.072,.27,amount);
    finalColor*=1.-inkGain*(.51*washEdge+.49*smoothstep(.33,.46,amount));
    float feather=clamp(fwidth(pool.g)*.64,.095,.27);
    float jet=smoothstep(.29-feather,.29+feather,pool.g);
    finalColor*=1.-fluidGain*(.22*smoothstep(.015,.3,pool.g)+.78*jet);
  }
  gl_FragColor=vec4(solidInk?vec3(0.):finalColor,1.);
  #include <colorspace_fragment>
}`

const sandDeformation=`
${noiseShader}
uniform sampler2D sandDistance;
uniform vec4 sandPokes[8];
vec3 sandBank(vec2 point){
  vec2 size=vec2(textureSize(sandDistance,0))*2.;
  vec2 coord=(point-vec2(512.,376.))/size+.5;
  float gap=max(0.,texture2D(sandDistance,coord).r*32.-1.);
  if(gap>19.)return vec3(0.);
  float weather=noiseAt(point*.042)+.24*noiseAt(point*.139);
  float width=9.4+6.65*weather;
  float rise=smoothstep(0.,.31*width,gap);
  float pile=(.61+.39*rise)*(1.-smoothstep(.31*width,width,gap));
  float lip=1.-smoothstep(.0,2.4,gap);
  float shoulder=1.-smoothstep(.0,.27,abs(gap/width-.32));
  float shade=-.32*lip+(.09+.096*weather)*shoulder-.11*smoothstep(.36,.56,gap/width)*(1.-smoothstep(.6,1.,gap/width));
  return vec3(pile*(4.04+.95*weather),shade,pile);
}
uniform float clock;
varying vec3 sandWorld;
#ifdef SAND_SLOPE
varying float slopeLight;
#endif
vec3 indentation(vec2 at){
  vec3 response=vec3(0.);
  for(int index=0;index<8;index++){
    vec4 poke=sandPokes[index];
    float age=clock-poke.z;
    if(poke.w<=0.||age<0.||age>=1.5)continue;
    vec2 offset=(at-poke.xy)/poke.w;
    float radius=length(offset);
    if(radius>2.6)continue;
    float force=(.62+.38*smoothstep(0.,.09,age))*(1.-smoothstep(.17,1.5,age));
    float hollow=exp(-3.6*radius*radius);
    float lip=radius-.78-.16*age;
    float pile=exp(-lip*lip*31.);
    float shadow=dot(offset,vec2(.79,.62))*hollow*2.8;
    vec2 plume=offset-vec2(.94,.34)*age*1.44;
    response+=vec3((.19*pile-hollow)*force,(.21*pile-.39*hollow+.37*shadow)*force,
      exp(-dot(plume,plume)*1.5)*(1.-smoothstep(.06,.81,age)));
  }
  return response;
}
`
export const sandboxVertex=`
${sandDeformation}
void main(){
  sandWorld=(modelMatrix*vec4(position,1.)).xyz;
  float push=max(-2.3,indentation(sandWorld.xz).x*1.65);
  #ifdef SAND_SLOPE
    slopeLight=.78+dot(normal,vec3(-.14,.21,-.11));
    sandWorld.y+=push*(1.-smoothstep(-3.,-1.,sandWorld.y));
  #else
    sandWorld.y+=sandBank(sandWorld.xz).x+push;
  #endif
  gl_Position=projectionMatrix*viewMatrix*vec4(sandWorld,1.);
}`

export const sandboxFragment=`
uniform float paperDusk;
uniform sampler2D sandMap;
${sandDeformation}
void main(){
  vec2 point=sandWorld.xz;
  vec2 wind=vec2(.94,.34);
  vec2 axes=vec2(dot(point,wind),dot(point,vec2(-wind.y,wind.x)));
  float form=noiseAt(point*.0046);
  float curl=noiseAt(axes*.0098+form*2.);
  float curve=axes.x+form*162.+curl*39.+sin(axes.y*.017)*16.;
  float crest=curve*.039+1.6*sin(axes.y*.009+curve*.017);
  float dune=.5+.5*sin(crest+.53*sin(crest));
  float lee=smoothstep(.46,.96,sin(crest-.9));
  vec3 sand=mix(vec3(.504,.305,.14),vec3(.84,.605,.302),.28+.39*dune+.26*form);
  sand-=vec3(.098,.073,.039)*lee;
  float slope=curve*.67+2.1*sin(axes.y*.069+form*11.)-.29*clock;
  float ripple=sin(slope)*(1.-smoothstep(.54,1.58,fwidth(slope)));
  float grain=texture2D(sandMap,axes/80.).r-.5;
  sand+=vec3(.94,.72,.47)*(.012*ripple+.059*grain);
  vec2 drift=vec2(axes.x-clock*37.,axes.y+sin(.019*axes.x+form)*4.8+curl*15.);
  float gust=noiseAt(drift*vec2(.013,.063));
  float streak=noiseAt((drift-vec2(clock*14.,0.))*vec2(.024,.35));
  float windPatch=noiseAt(drift*vec2(.021,.087)+vec2(19.3,71.64));
  float veil=smoothstep(.67,.95,gust)*(.14+.86*streak)*smoothstep(.442,.522,windPatch);
  sand=mix(sand,vec3(1.,.832,.532),veil*.31);
  vec3 bank=sandBank(point);
  sand*=1.+bank.y+.10*grain*bank.z;
  #ifdef SAND_SLOPE
    sand*=mix(1.,slopeLight,smoothstep(-.6,2.,sandWorld.y));
  #endif
  vec3 touch=indentation(point);
  sand*=1.+clamp(touch.y,-.58,.38);
  sand=mix(sand,vec3(1.,.827,.524),min(.54,touch.z*(.12+.39*streak)));
  sand*=mix(vec3(1.),vec3(.235,.286,.41),paperDusk);
  gl_FragColor=vec4(sand,.5);
}`

const reliefFields=`
varying float waterDistance, mountainMask;
`
const terrainColor=`
  float detailWeight=showResources?0.:1.-overview;
  float relief=0.;
  float texelSpan=length(fwidth(stonePoint));
  if(detailWeight>0.){
    vec2 groundUV=stonePoint.xz;
    float incline=1.-normalize(facingAxis).y;
    float stone=smoothstep(.039,.235,incline);
    float rockMix=max(stone,.55*mountainMask);
    float bank=1.-smoothstep(4.2,6.8,waterDistance);
    float snow=smoothstep(31.,38.,stonePoint.y)*(1.-smoothstep(.10,.51,incline));
    float meadow=0.,soil=0.,slate=0.;
    float nearby=1.-smoothstep(.23,1.08,texelSpan);
    if(terrainQuality>.5){
      meadow=texture2D(meadowMap,groundUV/21.).r-.5;
      soil=texture2D(earthMap,groundUV/16.).r-.5;
      vec2 rockUV=groundUV+stonePoint.y*vec2(.24,.72);
      slate=texture2D(slateMap,rockUV/24.).r-.5;
    }else{
      meadow=texture2D(meadowMap,groundUV/21.).r-.5;
      soil=meadow;
      slate=meadow;
    }
    float exposed=smoothstep(.03,.21,incline+nearby*.05*soil);
    float earthMix=max(bank,.53*exposed);
    vec3 earth=mix(vec3(.155,.108,.063),vec3(.386,.291,.165),smoothstep(3.4,5.6,waterDistance));
    vec3 base=mix(diffuseColor.rgb,earth,earthMix*.84);
    vec3 shale=mix(vec3(.238,.244,.2),vec3(.156,.166,.149),stone);
    base=mix(base,shale,rockMix*(1.-bank*.9));
    base=mix(base,vec3(.77,.782,.713),snow);
    relief=mix(mix(meadow,soil,earthMix),slate,rockMix*(1.-bank));
    relief*=nearby*detailWeight*(1.-.76*snow);
    diffuseColor.rgb=mix(diffuseColor.rgb,base,detailWeight)*(1.+.58*relief);
  }
`
const terrainNormal=`
  if(terrainQuality>.5){
    vec3 alongScreen=dFdx(-vViewPosition),acrossScreen=dFdy(-vViewPosition);
    vec3 tangent=cross(acrossScreen,normal),bitangent=cross(normal,alongScreen);
    float area=dot(tangent,alongScreen);
    vec3 slope=(dFdx(relief)*tangent+dFdy(relief)*bitangent)*sign(area);
    normal=normalize(normal-.013*slope/max(abs(area),.0001));
  }
`

export function surfaceDetail(material,ground=false,night,maps){
  const previous=material.onBeforeCompile
  material.customProgramCacheKey=()=>ground?'hills':'cut-stone'
  material.onBeforeCompile=function(shader,renderer){
    previous.call(this,shader,renderer)
    const fields='varying vec3 stonePoint; varying vec3 facingAxis; varying float finishKind;\n'
    shader.uniforms.night=night??{value:0}
    const bank=ground?reliefFields:''
    if(ground){
      Object.assign(shader.uniforms,maps)
      shader.fragmentShader='uniform sampler2D meadowMap,earthMap,slateMap; uniform float terrainQuality;\n'+
        shader.fragmentShader.replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n'+terrainNormal)
    }
    shader.vertexShader=fields+bank+(ground?'attribute float shoreRange, ridgeWeight;':'')+shader.vertexShader.replace('#include <project_vertex>',`
      stonePoint=position;
      ${ground?'waterDistance=shoreRange; mountainMask=ridgeWeight;':''}
      facingAxis=abs(normal);
      finishKind=${ground?'0.':'motion.x'};
      #include <project_vertex>`)
    shader.fragmentShader=fields+bank+'uniform float night;'+`
      float grain(vec3 cell){
        cell=fract(cell*.1031);
        cell+=dot(cell,cell.yzx+33.33);
        return fract((cell.x+cell.y)*cell.z);
      }
    `+shader.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      ${ground?terrainColor:''}
      float closeUp=1.-smoothstep(.08,.74,length(fwidth(stonePoint)));
      if(finishKind<-.5){
        vec2 projected=facingAxis.y>.5 ? stonePoint.xz : vec2(facingAxis.x>.5 ? stonePoint.z : stonePoint.x,stonePoint.y);
        vec2 cell=projected*(finishKind> -1.5 ? vec2(2.,3.3) : finishKind> -2.5 ? vec2(.68,5.) : vec2(3.1,4.1));
        cell.x+=.5*mod(floor(cell.y),2.);
        vec2 edge=abs(fract(cell)-.5);
        float grout=smoothstep(.409,.499,max(edge.x,edge.y));
        float variation=grain(vec3(floor(cell),finishKind));
        diffuseColor.rgb*=mix(1.,.93+.15*variation-.14*grout,closeUp);
      }
      ${ground?'':`
      if(finishKind< -3.5){
        float lit=smoothstep(.04+.32*grain(floor(stonePoint)),.97,night);
        totalEmissiveRadiance+=vec3(2.2,.76,.14)*lit;
      }
      if(diffuseColor.r>1.7){
        float power=mix(.42,1.,night);
        diffuseColor.rgb=vec3(.76,.326,.07)*power;
        totalEmissiveRadiance+=vec3(2.7,1.27,.28)*power;
      }`}
    `)
  }
}
