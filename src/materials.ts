import { assetBlob, finishes, models, preloadAssets } from './sceneAssets.ts'
import { earthenware } from './earthenware.ts'
import { hardwareFinish } from './castIron.ts'
import { paintedBottle } from './appliances.ts'
import { bankColor, bankLighting, gravelGLSL } from './riverSurface.ts'
import { groundAmbient } from './ambientOcclusion.ts'
import { roadLighting } from './roadShadow.ts'
import { farmSurface, toolRack, workFloor } from './farmSurfaces.ts'
import { enamelSign, houseWall, villageSurface } from './villageSurfaces.ts'
import { facade, siding, surroundings } from './architecture.ts'
import { tireField, tireWindow } from './tracks.ts'
import { gravelRelief, vergeGLSL } from './gravel.ts'
import { vergeRange } from './map.ts'
import { erosion } from './erosion.ts'
import { skylight } from './daylight.ts'
import { carSpace, chassisToShadow, exhaustLight, rearLight, shadowProjection, silhouette } from './vehicleLighting.ts'
import { canopyShade, shadeGLSL } from './light.ts'
import {yardMap,surveyUV} from './homesteads.ts'
import * as T from 'three'

type Tile = T.Texture<ImageBitmap | HTMLImageElement>
const artwork = new Map<Tile, URL>()
function paint(name: string, repeat = 1, anisotropy = 4) {
  const map = new T.Texture<ImageBitmap | HTMLImageElement>()
  map.name = name
  artwork.set(map, new URL(`../assets/world/${name}.webp`, import.meta.url))
  map.colorSpace = T.SRGBColorSpace
  map.wrapS = map.wrapT = T.MirroredRepeatWrapping
  map.repeat.set(repeat, repeat)
  map.anisotropy = anisotropy
  return map
}

function normalTile(name: string) {
  const map = paint(name + '-normal', 1, 4)
  map.colorSpace = T.NoColorSpace
  map.wrapS = map.wrapT = T.RepeatWrapping
  return map
}

export const daySky = paint('day-sky', 1, 1)
export const shoreHomes = paint('shore-homes', 1, 1)
shoreHomes.wrapS = shoreHomes.wrapT = T.ClampToEdgeWrapping
export const mountainLight = paint('mountain-light', 1, 4)
export const mountainDetail = paint('mountain-detail', 1, 4)
mountainDetail.colorSpace = mountainLight.colorSpace = T.NoColorSpace
mountainDetail.wrapS = mountainDetail.wrapT = T.RepeatWrapping
mountainLight.wrapS = mountainLight.wrapT = T.ClampToEdgeWrapping
const gravel = paint('alluvial', 1, 12)
// XY tangent normal, roughness or cavity, and height share a sampler (surface.mjs).
function surfaceTile(name: string) {
  const map = paint(name + '-surface', 1, 8)
  map.colorSpace = T.NoColorSpace
  return map
}
const wheelPaths = paint('pumice', 1, 12)
const wheelRelief = surfaceTile('pumice')
const clay = paint('slurry', 1, 8)
const clayNormal = surfaceTile('slurry')
clayNormal.wrapS = clayNormal.wrapT = T.MirroredRepeatWrapping
const relief = normalTile('wash')
relief.wrapS = relief.wrapT = T.MirroredRepeatWrapping
export const bed = erosion()
export const reeds = paint('susuki', 1, 2)
const asphalt = paint('binder', 1, 12)
const asphaltSurface = surfaceTile('binder')
asphaltSurface.wrapS = asphaltSurface.wrapT = T.RepeatWrapping
// Pair colour and packed relief to stay within the 16 fragment samplers.
// Both layers share UVs. Shaders decode only the colour layer from sRGB.
const arrays = new Map<T.DataArrayTexture, Tile[]>()
function surfacePair(name: string, wrap: T.Wrapping) {
  const layers = [paint(name), surfaceTile(name)]
  layers[0].colorSpace = T.NoColorSpace
  return textureLayers(name, wrap, layers)
}
function textureLayers(name: string, wrap: T.Wrapping, layers: Tile[]) {
  const pair = new T.DataArrayTexture(null,1,1,layers.length)
  // Allocate immutable storage without a CPU buffer. All layers are
  // filled explicitly by copyTextureToTexture below.
  pair.source.dataReady = false
  pair.wrapS = pair.wrapT = wrap
  pair.magFilter = T.LinearFilter
  pair.minFilter = T.LinearMipmapLinearFilter
  pair.generateMipmaps = true
  pair.anisotropy = 8
  pair.name = name
  arrays.set(pair,layers)
  return pair
}
// The packed normal tiles have identical dimensions and wrap. Sharing
// one unit leaves room for the live tire field on 16-sampler GPUs.
const looseSurfaces = textureLayers('road relief', T.MirroredRepeatWrapping, [
  wheelRelief, clayNormal, surfaceTile('churned'), surfaceTile('clay')
])
const hardSurfaces = surfacePair('bridge-deck',T.RepeatWrapping)
export const riverGravel = surfacePair('river-gravel',T.MirroredRepeatWrapping)
const shoulder = paint('makiba', 1, 8)
export const jointGravel = new T.MeshLambertMaterial({ map: shoulder, vertexColors: true, side: T.DoubleSide })
export const concrete = paint('concrete', 1, 8)
const patches = paint('patches', 1, 8)
const humus = paint('ochiba', 1, 8)
// The riverbank already uses all 16 fragment samplers. Store both
// roadside colours in one array and let the GPU filter them in linear light.
const vergeTiles = textureLayers('verge', T.MirroredRepeatWrapping, [shoulder, humus])
vergeTiles.colorSpace = T.SRGBColorSpace
const duff = paint('duff', 1, 4)
gravel.wrapS = gravel.wrapT = asphalt.wrapS = asphalt.wrapT = T.RepeatWrapping
const chips = paint('flaking', 1, 8)
const pitting = surfaceTile('flaking')
chips.wrapS = pitting.wrapS = T.RepeatWrapping
// Water runs down the vertical faces of the old abutments. Sample in
// metres after instance scale, so the stains never stretch along a curb.
export const abutment = new T.MeshPhongMaterial({
  map:paint('taika',1,8),normalMap:surfaceTile('taika'),
  shininess:14,specular:0x343529
})
abutment.onBeforeCompile=shader=>{
  shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>',`
    #include <uv_vertex>
    vec3 scale = vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
    vec3 p = position * scale;
    vec2 sampleUV = (abs(normal.y)>.58 ? p.xz : (abs(normal.x)>.58 ? p.zy : p.xy));
    vMapUv = sampleUV*.592+instanceMatrix[3].xz;
    vNormalMapUv=vMapUv;
  `)
  shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`
    vec4 grit=texture2D(normalMap,vNormalMapUv);
    vec2 slope=(grit.xy*2.-1.)*(1.-2.*mod(floor(vNormalMapUv),2.));
    normal=normalize(tbn*vec3(slope,.735));
    diffuseColor.rgb*=.71+.97*grit.a;
    specularStrength*=1.-grit.b;
  `)
}
export const pipework = new T.MeshPhongMaterial({
  map:chips,normalMap:pitting,shininess:27,specular:0x736f6a
})
pipework.onBeforeCompile=shader=>{
  shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>',`
    #include <uv_vertex>
    vec2 size=vec2(length(instanceMatrix[1].xyz),3.14159*length(instanceMatrix[0].xyz));
    vMapUv = uv.yx*size*.73+fract(instanceMatrix[3].xz*.321);
    vNormalMapUv=vMapUv;
  `)
  shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`
    vec4 skin=texture2D(normalMap,vNormalMapUv);
    normal=normalize(tbn*vec3((skin.xy*2.-1.)*.61,1.));
    specularStrength*=1.-.81*skin.b;
    diffuseColor.rgb*=1.24;
  `)
}
// Feed the local, mipmapped reflection probe into Three's physical BRDF.
// Only a diffuse copy of the sheet goes into the probe itself.
const steel = paint('roadsteel', 1, 12)
export const railReflection = new T.MeshLambertMaterial({
  map: steel, vertexColors: true, side: T.DoubleSide
})
export const guardrail = new T.MeshStandardMaterial({
  map: steel, normalMap: surfaceTile('roadsteel'), vertexColors: true, side: T.DoubleSide
})
const reflectedSteel = `
  vec3 ray = reflect(-geometryViewDir, normal) * mat3(viewMatrix);
  radiance = textureLod(railSky, ray, 6.5 * material.roughness).rgb;
  #include <lights_fragment_end>
`
// One atlas and one draw per support, including the porcelain and rubber.
// The probe gets the same albedo without sampling its own reflection.
const poleSkin = paint('denchu', 1, 8)
export const distributionPole = new T.MeshStandardMaterial({
  map: poleSkin, normalMap: surfaceTile('denchu'), vertexColors: true
})
export const poleReflection = new T.MeshLambertMaterial({ map: poleSkin, vertexColors: true })
for (const material of [distributionPole, poleReflection]) {
  material.onBeforeCompile = shader => {
    const surface = 'varying float vFinish;\n'
    shader.vertexShader = surface + 'attribute float finish;\n' +
      shader.vertexShader.replace('#include <uv_vertex>', `
        #include <uv_vertex>
        vFinish = finish;
        // Different portions of the same stock on consecutive poles.
        vMapUv += fract(modelMatrix[3].xz * vec2(.37,.19));
      `)
    shader.fragmentShader = surface + shader.fragmentShader.replace('#include <map_fragment>', `
      float tile = floor(vFinish + .5);
      vec2 origin = vec2(mod(tile,2.), 1. - step(2.,tile)) * .5;
      vec2 flip = 1. - 2.*mod(floor(vMapUv),2.);
      vec2 atlas = origin + .25 + .46 * (fract(vMapUv) - .5) * flip;
      // Take gradients before folding the coordinates at the mirror seams.
      vec2 dx = .46 * dFdx(vMapUv) * flip, dy = .46 * dFdy(vMapUv) * flip;
      // Offset the fine grain around the shaft to break the symmetry of
      // mirrored aggregate and timber checks at the cylinder seam.
      vec2 grain = vMapUv * vec2(2., 1.71) + vec2(.43, .29);
      vec2 turn = 1. - 2.*mod(floor(grain),2.);
      vec2 detail = origin + .25 + .46 * (fract(grain) - .5) * turn;
      vec2 gx = .46 * dFdx(grain) * turn, gy = .46 * dFdy(grain) * turn;
      if (tile < 4.) {
        vec3 base = textureGrad(map, atlas, dx, dy).rgb;
        if (tile < 2.) base = mix(base, textureGrad(map, detail, gx, gy).rgb, .48);
        if (tile == 0.) base *= vec3(1.,1.09,1.19);
        diffuseColor.rgb *= base;
      }
    `)
    if (material === poleReflection) return
    shader.uniforms.railSky = surroundings
    shader.fragmentShader = 'uniform samplerCube railSky;\n' + shader.fragmentShader
      .replace('#include <roughnessmap_fragment>', `
        vec4 skin = tile < 4. ? textureGrad(normalMap, atlas, dx, dy)
          : vec4(vec2(128./255.), tile == 4. ? .21 : .62, 8./255.);
        vec2 slope = flip * (skin.rg * 255. - 128.) / 124.;
        if (tile < 2.) {
          vec4 fine = textureGrad(normalMap, detail, gx, gy);
          slope = mix(slope, turn * (fine.rg * 255. - 128.) / 124., .48);
          skin.b = mix(skin.b, fine.b, .48);
        }
        float roughnessFactor = skin.b;
      `).replace('#include <metalnessmap_fragment>', `
        // A dull oxide film scatters some skylight on the zinc bands.
        float metalnessFactor = .63 * saturate((skin.a * 255. - 8.) / 240.);
      `).replace('#include <normal_fragment_maps>', `
        normal = normalize(tbn * vec3(slope, sqrt(saturate(1.-dot(slope,slope)))));
      `).replace('#include <lights_fragment_end>', reflectedSteel)
  }
}
guardrail.onBeforeCompile = shader => {
  shader.uniforms.railSky = surroundings
  shader.uniforms.grime = { value: chips }
  const joint = 'varying vec2 vJoint;\n'
  shader.vertexShader = joint + 'attribute vec2 joint;\n' +
    shader.vertexShader.replace('#include <uv_vertex>', `
      #include <uv_vertex>
      #ifdef USE_INSTANCING
        vMapUv += fract(instanceMatrix[3].xz * .317);
        vNormalMapUv = vMapUv;
        vJoint = vec2(1.);
      #else
        vJoint = joint;
      #endif
    `)
  shader.fragmentShader = joint + 'uniform samplerCube railSky; uniform sampler2D grime;\n' +
    shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      vec4 finish = texture2D(normalMap, vNormalMapUv);
      // A second scale of fine spotting breaks up reflected repeats.
      vec3 grit = texture2D(grime, vMapUv * vec2(1.71,.56)).rgb;
      float dirt = .17 + .71 * (1.-smoothstep(.06,.49,grit.b));
      diffuseColor.rgb *= mix(vec3(1.),grit * 1.27,dirt);
      float oxide = smoothstep(.08,.25,diffuseColor.r-diffuseColor.b);
      diffuseColor.rgb *= mix(vec3(1.),vec3(1.05,.74,.58),oxide);
      // Contact shadow under each washer, with fine iron runoff that
      // follows gravity down the folds even where the sheet slopes.
      if (vJoint.x < .14) {
        float x = vJoint.x - .074;
        float y = vJoint.y - .132 * clamp(floor(vJoint.y/.132+.72),-1.,1.);
        float ring = length(vec2(x,y));
        float stain = 1.-smoothstep(.025,.038+.015*grit.b,ring);
        float drip = 1.-smoothstep(.001,.009,abs(x+.004*(grit.g-.5)));
        drip *= smoothstep(-.095,-.024,y)*(1.-smoothstep(-.03,-.01,y));
        diffuseColor.rgb *= mix(vec3(1.),vec3(.46,.13,.044),
          saturate((stain+.73*drip)*(.94-.57*grit.b)));
        diffuseColor.rgb *= .48 + .52*smoothstep(.024,.037,ring);
      }
    `).replace('#include <roughnessmap_fragment>', `
      float roughnessFactor = min(.94, finish.b + .21 * dirt);
    `).replace('#include <metalnessmap_fragment>', `
      float metalnessFactor = saturate((finish.a * 255. - 8.) / 240.) * (1. - dirt);
    `).replace('#include <normal_fragment_maps>', `
      vec2 slope = (finish.rg * 255. - 128.) / 126.;
      slope *= 1. - 2. * mod(floor(vNormalMapUv),2.);
      normal = normalize(tbn * vec3(slope, sqrt(saturate(1.-dot(slope,slope)))));
    `).replace('#include <lights_fragment_end>', reflectedSteel)
}

// Turned fasteners, rubber gaskets and the microprismatic amber lens.
export const railFittings = new T.MeshStandardMaterial({
  map: steel, vertexColors: true, roughness: .48, metalness: .54
})
railFittings.onBeforeCompile = shader => {
  shader.uniforms.railSky = surroundings
  shader.fragmentShader = 'uniform samplerCube railSky;\n' +
    shader.fragmentShader.replace('#include <map_fragment>', `
      vec3 patina = texture2D(map,vMapUv*vec2(.34,1.)+vec2(.31,.22)).rgb;
      diffuseColor.rgb *= .17 + 1.03 * patina;
    `).replace('#include <metalnessmap_fragment>', `
      #include <metalnessmap_fragment>
      if (vColor.r > .9 && vColor.b < .02) {
        // Stagger the prism rows, filtering down to amber at distance.
        vec2 p = (vMapUv - .5) * 29.;
        float detail = 1. - smoothstep(.35,1.1,length(fwidth(p)));
        p.x += .5 * mod(floor(p.y),2.);
        vec2 cell = fract(p) - .5;
        float glint = smoothstep(.22,.46,abs(cell.x) + .5 * cell.y);
        float prism = mix(.76, .50 + .83*glint, detail);
        float facing = abs(dot(normalize(vViewPosition),normalize(vNormal)));
        float radius = length(vMapUv-.5);
        float rim = smoothstep(.4,.49,radius);
        float boss = 1.-smoothstep(.033,.048,radius);
        diffuseColor.rgb = vColor.rgb * prism * (1.-.4*rim-.72*boss) * (.73+.37*patina.r);
        totalEmissiveRadiance += diffuseColor.rgb * (.12 + .52*pow(facing,10.));
        roughnessFactor = .19;
        metalnessFactor = 0.;
      } else {
        metalnessFactor *= smoothstep(.03,.16,vColor.b) * smoothstep(.08,.51,patina.b);
        roughnessFactor += .28 * (1. - patina.b);
      }
    `).replace('#include <lights_fragment_end>', reflectedSteel)
}
// The bridge meshes carry metric UVs. Keep both samples registered at
// grazing angles, including when a rail wraps across the texture seam.
function bridgeSurface(name: string) {
  const map = paint(name, 1, 12)
  const normalMap = surfaceTile(name)
  for (const tile of [map, normalMap]) tile.wrapS = tile.wrapT = T.RepeatWrapping
  return new T.MeshStandardMaterial({ map, normalMap, vertexColors: true, side: T.DoubleSide })
}
const unpackBridgeNormal = `
  vec2 slope = (finish.rg * 255. - 128.) / 126.;
  normal = normalize(tbn * vec3(slope, sqrt(saturate(1.-dot(slope,slope)))));
`

export const bridgeStone = bridgeSurface('bridge-cast')
bridgeStone.onBeforeCompile = shader => {
  shader.uniforms.moss = { value: duff }
  shader.uniforms.damp = { value: bed }
  shader.fragmentShader = 'uniform sampler2D moss, damp;\n' +
    shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      vec4 finish = texture2D(normalMap, vNormalMapUv);
      // The blue component of the vertex tint is lowest at damp toes,
      // joints and drip edges. Let moss creep into the shaded pores.
      vec3 mat = texture2D(moss, vMapUv*2.83).rgb;
      float wet = texture2D(damp, vMapUv*1.41).r;
      float growth = smoothstep(.76,1.16,wet + .53*(1.-vColor.b)
        + .45*(1.-finish.a) + .98*(mat.g-mat.r));
      diffuseColor.rgb *= (finish.a * 255. - 8.) / 240.;
      diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.61,.86,.22)*(.018+.93*mat.g),growth*.89);
    `).replace('#include <roughnessmap_fragment>', `
      float roughnessFactor = clamp(finish.b-.24*wet+.26*growth,.36,1.);
    `).replace('#include <normal_fragment_maps>', unpackBridgeNormal)
}

export const bridgeRail = bridgeSurface('bridge-enamel')
export const bridgeReflection = new T.MeshLambertMaterial({ map: bridgeRail.map, vertexColors: true })
bridgeRail.onBeforeCompile = shader => {
  shader.uniforms.railSky = surroundings
  shader.uniforms.flakes = { value: chips }
  shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `
    #include <uv_vertex>
    vec2 phase = fract(mat2(.357,.119,-.147,.217)*instanceMatrix[3].xz);
    vMapUv = vMapUv*(.92+.19*phase.y)+phase;
    vNormalMapUv = vMapUv;
  `)
  shader.fragmentShader = 'uniform samplerCube railSky; uniform sampler2D flakes;\n' +
    shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      vec4 finish = texture2D(normalMap, vNormalMapUv);
      vec3 patina = texture2D(flakes, mat2(.87,.147,-.147,.87)*vMapUv).rgb;
      float wear = 1.-smoothstep(.06,.57,patina.b);
      float oxide = smoothstep(.075,.31,patina.r-patina.b);
      diffuseColor.rgb *= mix(vec3(1.),patina*vec3(1.35,1.23,1.12),.095+.7*wear);
    `).replace('#include <roughnessmap_fragment>', `
      float roughnessFactor = clamp(finish.b+.28*oxide-.13*(1.-vColor.r),.23,.94);
    `).replace('#include <metalnessmap_fragment>', `
      // Darker, bare galvanized collars and the village tubes are more
      // reflective than the white paint and its oxidised fasteners.
      float zinc = 1.-smoothstep(.38,.93,vColor.r);
      float metalnessFactor = max(.69*zinc,(finish.a*255.-8.)/240.)*(1.-oxide);
    `).replace('#include <normal_fragment_maps>', unpackBridgeNormal)
      .replace('#include <lights_fragment_end>', reflectedSteel)
}
const grass = paint('kaya')
const pasture = paint('grass', 1, 4)
const stone = paint('basalt')
stone.wrapS = stone.wrapT = T.RepeatWrapping
const joinery = paint('hamlet',1,8)
const patina = surfaceTile('hamlet')
export const porcelain = (map: T.Texture, round: boolean) => enamelSign(map, patina, round)
export const zinc = villageSurface(joinery,patina,'steel','mesh')
// The grocery bicycle stays out of the reflection cube. Its rims and
// brushed basket use the same local sky as the shop glass and the car.
export const bikePaint = new T.MeshStandardMaterial({vertexColors:true})
bikePaint.onBeforeCompile=shader=>{
  shader.uniforms.surface={value:patina}
  shader.uniforms.railSky=surroundings
  const fields='varying vec3 coating; varying vec2 cycleUV, wheelUV;\n'
  shader.vertexShader=fields+'attribute vec3 coat;\n'+shader.vertexShader.replace('#include <uv_vertex>',`
    #include <uv_vertex>
    coating=coat;
    cycleUV=vec2(position.x+.43*position.z,position.y+.22*position.z);
    wheelUV=uv;
  `)
  shader.fragmentShader=fields+'uniform samplerCube railSky; uniform sampler2D surface;\n'+shader.fragmentShader
    .replace('#include <roughnessmap_fragment>',`
      vec2 tex=.25+.117*cycleUV;
      vec4 zinc=texture2D(surface,tex);
      float worn=(1.-smoothstep(.17,.61,zinc.a))*coating.x;
      float roughnessFactor=clamp(coating.y+.33*worn+.07*(zinc.b-.44),.17,.975);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.195,.082,.041),worn*.54);
      diffuseColor.rgb*=1.08-.26*worn;
    `)
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=coating.x*(1.-worn);')
    .replace('#include <normal_fragment_maps>',`
      // The angled rubber tread should disappear before it aliases.
      float lug=wheelUV.x*83.+abs(wheelUV.y-.5)*5.7;
      float tread=sin(lug*6.283185)*coating.z*(1.-smoothstep(.17,.48,fwidth(lug)));
      diffuseColor.rgb*=1.+.27*tread;
      vec3 tangent=normalize(abs(normal.x)<.8?cross(normal,vec3(1.,0.,0.)):cross(normal,vec3(0.,1.,0.)));
      vec2 bump=zinc.xy-.5;
      normal=normalize(normal+tangent*(bump.x*.11+tread*.143)+cross(normal,tangent)*(bump.y*.11));
    `)
    .replace('#include <lights_fragment_end>',reflectedSteel)
}
export const gasTank = paintedBottle(joinery,patina)
export const carpentry = villageSurface(joinery,patina,'cedar')
export const reed = villageSurface(joinery,patina,'cedar','mesh')
reed.side = T.DoubleSide
export const footing = villageSurface(joinery,patina,'concrete')
export const kerbStone = villageSurface(joinery,patina,'concrete','mesh')
kerbStone.side = T.DoubleSide
export const steelwork = villageSurface(joinery,patina,'steel')
export const drainPipe = villageSurface(joinery,patina,'steel','pipe')
export const firedClay = villageSurface(joinery,patina,'ceramic','mesh')
firedClay.vertexColors = false

function exterior(map: T.Texture, name: string) {
  const normal = name === 'kawara' ? surfaceTile(name) : normalTile(name)
  normal.wrapS = normal.wrapT = T.MirroredRepeatWrapping
  if (name === 'kawara') {
    // Mirroring the pitch would alternate uphill and downhill overlaps.
    map.wrapS = map.wrapT = normal.wrapS = normal.wrapT = T.RepeatWrapping
    return siding(map, normal, true, bed)
  }
  return siding(map, normal, name === 'tin')
}
export const farmBoards = farmSurface(paint('sugiita',1,8), surfaceTile('sugiita'))
export const farmSteel = farmSurface(paint('totan',1,8), surfaceTile('totan'), true)
export const farmFloor = workFloor(concrete,abutment.normalMap!)
export const toolWall = toolRack(paint('naya',1,8))
export const timber = houseWall(paint('cladding',1,8), surfaceTile('cladding'))
export const slats = siding(paint('itakura'), surfaceTile('itakura'))
export const riceLeaf = paint('ine')
export const riceSurface = surfaceTile('ine')
export const paddyMud = paint('naedoko')
export const mudRelief = surfaceTile('naedoko')
export const mudbank = new T.MeshPhongMaterial({
  map:paint('bund',1,8), normalMap:surfaceTile('bund'),
  side:T.DoubleSide, vertexColors:true, specular:0x322d29, shininess:14
})
mudbank.onBeforeCompile = shader => {
  shader.fragmentShader=shader.fragmentShader.replace('#include <normal_fragment_maps>',`
    vec4 loam = texture2D(normalMap,vNormalMapUv);
    normal=normalize(tbn*vec3(loam.rg*2.-1.,1.16));
    diffuseColor.rgb *= .68+.7*loam.a;
    specularStrength *= 1.-.91*loam.b;
  `)
}
export const masonry = new T.MeshLambertMaterial({
  map: stone,
  normalMap: normalTile('basalt'),
  side: T.DoubleSide,
  vertexColors: true
})
export const retainingWall = new T.MeshPhongMaterial({
  map: paint('scree', 1, 8), normalMap: surfaceTile('scree'),
  side: T.DoubleSide, vertexColors: true, specular: 0x39372f, shininess: 9
})
retainingWall.map!.wrapS = retainingWall.map!.wrapT = T.RepeatWrapping
retainingWall.normalMap!.wrapS = retainingWall.normalMap!.wrapT = T.RepeatWrapping
retainingWall.onBeforeCompile = shader => {
  shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
    vec4 rock = texture2D(normalMap, vNormalMapUv);
    normal = normalize(tbn * vec3(rock.xy * 2. - 1., 1.08));
    diffuseColor.rgb *= mix(vec3(.44,.49,.55),vec3(1.25,1.22,1.09),rock.a);
    specularStrength *= (1.-.85*rock.b)*rock.a;
  `)
}
const mineral = paint('nurikabe',1,8), lime = surfaceTile('nurikabe')
export const plaster = houseWall(mineral,lime,true)
export const pots = earthenware(mineral,lime,joinery)
export const sashes = facade(paint('sashes', 1, 8), 'sashes')
export const workshop = facade(paint('workshop', 1, 8), 'workshop')
export const noren = facade(paint('noren', 1, 8), 'noren')
export const tile = exterior(paint('kawara',1,8), 'kawara')
export const tin = exterior(paint('tin'), 'tin')
export const glass = facade(paint('engawa', 1, 8), 'house')
export const entry = facade(paint('machiya', 1, 8), 'entry')
export const store = facade(paint('shouten', 1, 8), 'shop')
export const provisions = new T.MeshStandardMaterial({
  map: paint('shotengai',1,8), vertexColors:true, roughness:.39
})
provisions.onBeforeCompile=shader=>{
  shader.uniforms.street=surroundings
  shader.fragmentShader='uniform samplerCube street;\n'+shader.fragmentShader
    .replace('#include <lights_fragment_end>', `
      vec3 ray = reflect(-geometryViewDir,normal)*mat3(viewMatrix);
      radiance = textureLod(street,ray,2.).rgb;
      #include <lights_fragment_end>
      reflectedLight.indirectDiffuse *= 1.83;
    `)
}
export const shopWindow = new T.MeshBasicMaterial({
  transparent: true, depthWrite:false
})
shopWindow.onBeforeCompile=shader=>{
  shader.uniforms.street=surroundings
  shader.vertexShader = 'varying vec3 eye, paneNormal; varying vec2 pane;\n' + shader.vertexShader.replace('#include <project_vertex>', `
    #include <project_vertex>
    eye = -mvPosition.xyz*mat3(viewMatrix);
    paneNormal = mat3(modelMatrix)*normal;
    pane = uv;
  `)
  shader.fragmentShader = 'uniform samplerCube street; varying vec3 eye, paneNormal; varying vec2 pane;\n' + shader.fragmentShader
    .replace('#include <opaque_fragment>', `
      vec2 p = pane;
      vec3 n = normalize(paneNormal);
      n.xz += vec2(n.z,-n.x)*(.014*sin(3.2*floor(p.x*4.))+.003*sin(p.y*18.));
      vec3 ray = reflect(-normalize(eye),normalize(n));
      float fresnel = 1.-saturate(dot(n,normalize(eye)));
      float border = 1.-smoothstep(.0,.09,min(min(p.x,1.-p.x),min(p.y,1.-p.y)));
      vec3 reflection = textureLod(street,ray,1.2+border).rgb;
      outgoingLight = reflection*vec3(.69,.78,.8)+vec3(.015,.018,.02);
      diffuseColor.a = .14+.54*pow(fresnel,3.)+.09*border;
      #include <opaque_fragment>
    `)
}
export const bark = new T.MeshLambertMaterial({ map: paint('sugiBark') })
bark.map!.wrapS = bark.map!.wrapT = T.RepeatWrapping
bark.onBeforeCompile = shader => {
  shader.vertexShader = 'varying vec3 woodTint;\n' + shader.vertexShader.replace('#include <uv_vertex>', `
    #include <uv_vertex>
    vec2 shift = fract(instanceMatrix[3].xz * vec2(.337,.671));
    vMapUv += shift;
  `).replace('#include <begin_vertex>', `
    #include <begin_vertex>
    float shade = smoothstep(-.08,.32,transformed.y);
    woodTint = mix(vec3(.26,.39,.23),vec3(.76,.71,.64),shade)*(.61+.57*shift.x);
  `)
  shader.fragmentShader = 'varying vec3 woodTint;\n' + shader.fragmentShader.replace('#include <map_fragment>', `
    #include <map_fragment>
    diffuseColor.rgb *= woodTint;
  `)
}
export const pearArt = paint('nashi', 1, 2)
export const pearLeaf = paint('nashi-leaf', 1, 4)
export const vegetables = paint('hatake', 1, 4)
export const harbour = paint('harbour', 1, 8)
export const cypress = paint('hinoki', 1, 8)
export const grain = surfaceTile('hinoki')
export const gelcoat = paint('gelcoat', 1, 8)
export const scuffs = surfaceTile('gelcoat')
export const windRipples = paint('nami', 1, 8)
export const piles = paint('yake', 1, 6)
export const hemp = paint('tsuna', 1, 4)
export const branchArt = paint('twigs', 1, 2)
export const sprigs = paint('sprigs', 1, 4)
export const cherrySprays = paint('somei', 1, 4)
export const springArt = paint('vernal', 1, 4)
export const fronds = paint('shida', 1, 4)
export const dustArt = paint('spindrift')
dustArt.colorSpace = T.NoColorSpace
export const forestBark = new T.MeshPhongMaterial({
  map: paint('kawa',1,8),
  normalMap: surfaceTile('kawa'),
  specular:0x363130, shininess:14
})
forestBark.map!.wrapS = forestBark.map!.wrapT = T.RepeatWrapping
forestBark.normalMap!.wrapS = forestBark.normalMap!.wrapT = T.RepeatWrapping
export const cherryWood = new T.MeshPhongMaterial({
  map: paint('yamazakura'), normalMap: surfaceTile('yamazakura'),
  color: 0xc2bbb9, specular: 0x343233, shininess: 12
})
cherryWood.map!.wrapS = cherryWood.map!.wrapT = T.RepeatWrapping
cherryWood.normalMap!.wrapS = cherryWood.normalMap!.wrapT = T.RepeatWrapping
cherryWood.onBeforeCompile = shader => {
  shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `
    vec4 wood = texture2D(normalMap, vNormalMapUv);
    normal = normalize(tbn * vec3(wood.xy * 2. - 1., .78));
    diffuseColor.rgb *= .73 + .54*wood.a;
    specularStrength *= 1. - .82 * wood.b;
  `)
}
// The flare at the base is a separate, terrain-conforming mesh. Project
// moss in world space so the patches cross from the trunk onto its roots.
forestBark.onBeforeCompile = shader => {
  shader.uniforms.moss = { value: duff }
  shader.uniforms.dampness = { value: bed }
  const varyings = 'varying vec2 mossUV; varying float rootHeight;\n'
  shader.vertexShader =
    varyings +
    shader.vertexShader.replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>
     vec2 shift = fract(instanceMatrix[3].xz * vec2(.337,.671));
     vMapUv = vMapUv*vec2(2.,1.4) + shift;
     vNormalMapUv = vMapUv;`
    ).replace('#include <project_vertex>', `
      #include <project_vertex>
      rootHeight = transformed.y * length(instanceMatrix[1].xyz);
      vec3 woodPos = (instanceMatrix*vec4(transformed,1.)).xyz;
      mossUV = (woodPos.xz + vec2(.38,-.79)*woodPos.y)*.69;
    `)
  shader.fragmentShader =
    varyings + 'uniform sampler2D moss, dampness;\n' +
    shader.fragmentShader.replace('#include <normal_fragment_maps>',`
      vec4 ridges=texture2D(normalMap,vNormalMapUv);
      float foot = 1.-smoothstep(.23,2.47,rootHeight);
      float ledge = (normal*mat3(viewMatrix)).y;
      // Favour wet crevices and the upper surfaces of exposed roots.
      vec3 velvet = texture2D(moss,mossUV).rgb;
      float wet = texture2D(dampness,mossUV*.37).r;
      float growth = smoothstep(.66,.93,wet+.23*ledge+.24*(1.-ridges.a)+.68*(velvet.g-velvet.r));
      growth *= foot*(.47+.48*smoothstep(-.19,.67,ledge));
      normal=normalize(tbn*vec3((ridges.rg*2.-1.)*(1.-.55*growth),.865));
      specularStrength *= (1.-.73*ridges.b)*(1.-.89*growth);
      diffuseColor.rgb *= .46+.84*ridges.a;
      diffuseColor.rgb *= mix(vec3(.47,.57,.45),vec3(1.04,1.02,.94),smoothstep(.03,3.8,rootHeight));
      vec3 cushion = vec3(.47,.86,.12)*(.037+1.23*velvet.g);
      diffuseColor.rgb = mix(diffuseColor.rgb,cushion,growth);
    `)
}
// One shared sheet supplies end grain, woven tarp, kerbs and shingle.
export const margins = paint('margins', 1, 6)
export const kohan = paint('kohan', 1, 8)
export const bridgeFinish = new T.MeshPhongMaterial({
  map: kohan, normalMap: normalTile('kohan'), normalScale: new T.Vector2(.53,.53),
  specular: 0x32322f, shininess: 12, vertexColors: true, side: T.DoubleSide
})
export const hardware = hardwareFinish(paint('hardware',1,8),surfaceTile('hardware'),surroundings)
export const millAtlas = paint('sawmill', 1, 8)
export const millNormal = normalTile('sawmill')
export const boards = new T.MeshLambertMaterial({ map: millAtlas })
boards.onBeforeCompile = shader => {
  shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `
    #include <uv_vertex>
    vec2 shift = fract(instanceMatrix[3].xy*vec2(.35,.91));
    vMapUv = .016 + shift*vec2(.09,.31) + uv*vec2(.37,.15);`)
}
// Sawn ends stay circular at either end of the instanced timber stacks.
export const logs = new T.MeshLambertMaterial({ map: millAtlas, normalMap: millNormal })
logs.onBeforeCompile = shader => {
  shader.uniforms.ends = { value: margins }
  shader.vertexShader =
    'varying vec3 cut;\n' +
    shader.vertexShader.replace(
      '#include <uv_vertex>',
      `
    #include <uv_vertex>
    float turn = dot(instanceMatrix[3].xz,vec2(4.09,13.07));
    float c=cos(turn), s=sin(turn);
    cut=vec3(mat2(c,s,-s,c)*position.xz,abs(normal.y));
    vMapUv.y*=3.7;
    vMapUv+=fract(instanceMatrix[3].yz*.981);`
    )
  shader.fragmentShader =
    'varying vec3 cut; uniform sampler2D ends;\n' +
    shader.fragmentShader.replace(
      '#include <map_fragment>',
      `
    vec2 grainUV = mod(vMapUv,2.)-1.;
    vec2 sideUV = vec2(.012,.512)+.476*(1.-abs(grainUV));
    vec3 surface = texture2D(map, sideUV,-.48).rgb*1.25;
    if (cut.z>.5) {
      float r=length(cut.xy);
      vec3 grain=texture2D(ends,vec2(.25,.75)+.48*cut.xy,-.74).rgb;
      // Radial drying splits thin out towards the heartwood.
      float split = min(abs(cut.x+.13*cut.y),abs(cut.y-.51*cut.x));
      float check = smoothstep(.16,.42,r)*(1.-smoothstep(.0,.014,split));
      grain *= (1.-.75*check)*(1.-.34*smoothstep(.35,.47,r));
      surface=mix(surface,grain*vec3(.95,1.27,1.38),1.-smoothstep(.44,.48,r));
    }
    diffuseColor.rgb*=surface;`
    ).replace('#include <normal_fragment_maps>', `
      vec3 ridges = texture2D(normalMap,sideUV).xyz*2.-1.;
      ridges.xy *= -.7*sign(grainUV);
      if (cut.z<.5) normal = normalize(tbn*ridges);`)
}
export const canopy = paint('grove', 1, 2)
export const sugi = paint('cryptomeria', 1, 2)
export const canvasCloth = new T.MeshLambertMaterial({
  map: paint('awning', 1, 8), vertexColors: true, side: T.DoubleSide
})
export const notices = new T.MeshLambertMaterial({ map: paint('keiji', 1, 8) })
export const shrubs = paint('tsutsuji', 1, 4)
export const hedgeShoots = paint('satsuki', 1, 4)
// Moss cushions share the forest floor texture with the shaded patches
// on the stone. Offset every clump to avoid a repeated bright spot.
export const mossCushion = new T.MeshLambertMaterial({ map: duff })
mossCushion.onBeforeCompile = shader => {
  shader.vertexShader = shader.vertexShader.replace('#include <uv_vertex>', `
    #include <uv_vertex>
    vMapUv = vMapUv*vec2(.74,.4) + instanceMatrix[3].xz;
  `)
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
    vec3 mat = texture2D(map,vMapUv).rgb;
    diffuseColor.rgb *= vec3(.79,1.,.26)*(.051+1.86*mat.g);
  `)
}
// Each stone samples a separate patch of the mossy or exposed half.
export const fieldstone = new T.MeshStandardMaterial({
  map: paint('andesite', 1, 12), normalMap: surfaceTile('andesite'),
  vertexColors: true, side: T.DoubleSide
})
fieldstone.onBeforeCompile = shader => {
  shader.uniforms.cushion = { value: duff }
  shader.uniforms.colonies = { value: bed }
  shader.uniforms.canopyShade = { value: canopyShade }
  const coords = 'varying vec3 rockCoord, rockPoint; varying vec4 exposure;\n'
  shader.vertexShader = coords + 'attribute vec3 stoneCoord; attribute vec4 weather;\n' +
    shader.vertexShader.replace('#include <uv_vertex>', `
      #include <uv_vertex>
      rockCoord = stoneCoord;
      rockPoint = position;
      exposure = weather;
    `)
  shader.fragmentShader = coords + shadeGLSL + 'uniform sampler2D cushion, colonies;\n' + shader.fragmentShader
    .replace('#include <map_fragment>', `
      // Blend on the unperturbed world normal. Each slope map supplies
      // derivatives in its own two world axes, including across the coping.
      vec3 axis = normalize(vNormal * mat3(viewMatrix));
      vec3 weight = pow(abs(axis), vec3(6.));
      weight /= dot(weight,vec3(1.));
      float exposed = step(.5,rockCoord.x);
      vec3 p = vec3(2.*rockCoord.x-exposed,rockCoord.yz);
      vec2 sx = vec2((p.z+exposed)*.5,p.y);
      vec2 sy = vec2(rockCoord.x,p.z);
      vec2 sz = rockCoord.xy;
      vec3 base = weight.x*texture2D(map,sx).rgb + weight.y*texture2D(map,sy).rgb
                + weight.z*texture2D(map,sz).rgb;
      vec4 xRock = texture2D(normalMap,sx);
      vec4 yRock = texture2D(normalMap,sy);
      vec4 zRock = texture2D(normalMap,sz);
      vec4 stone = xRock*weight.x+yRock*weight.y+zRock*weight.z;
      // Shade and moisture extend across joints. Lichen colonies break
      // up on the exposed grain. Moss follows ledges and sheltered cracks.
      vec2 bank = rockPoint.xz + rockPoint.y*vec2(.71,-.93);
      float shade = shelter(rockPoint.xz);
      float ledge = axis.y * (gl_FrontFacing ? 1. : -1.);
      float pocket = texture2D(colonies,bank*.224).r;
      vec3 mp = rockPoint*1.35;
      vec3 velvet = weight.x*texture2D(cushion,mp.zy).rgb + weight.y*texture2D(cushion,mp.xz).rgb
                  + weight.z*texture2D(cushion,mp.xy).rgb;
      float tuft = velvet.g-.63*velvet.r;
      float dew = exposure.r + .26*(shade-.4) + .64*(pocket-.5);
      float growth = smoothstep(.79,1.13,dew + .32*ledge + .39*(1.-exposure.a)
                       + 2.8*tuft + .61*(stone.b-.69));
      vec3 moss = vec3(.62,.85,.11)*(.049+velvet.g*1.99+tuft*.84);
      float crust = texture2D(colonies, (p.xy+p.z*vec2(.67,-.73))*1.56).r;
      float fleck = smoothstep(.698,.755,crust + .42*(base.g-.14) + .23*(stone.a-.86));
      vec3 lichen = vec3(.64,.69,.596)*(.65+base.g);
      base = mix(base*.83+vec3(.018,.021,.024), lichen, fleck*exposure.g);
      diffuseColor.rgb *= mix(base,moss,growth) * stone.a;
    `).replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      // Lift diffuse skylight on open, lichen-covered shoulders without
      // bleaching the sunlit faces or filling the recesses.
      reflectedLight.indirectDiffuse *= 1. + exposure.a * exposure.b * (.82 + .68*shade + fleck);
    `).replace('#include <roughnessmap_fragment>', `
      float roughnessFactor = mix(max(.32,stone.b-.23*exposure.b),.93,growth);
    `).replace('#include <normal_fragment_maps>', `
      vec2 dx = xRock.rg*2.-1., dy = yRock.rg*2.-1., dz = zRock.rg*2.-1.;
      vec3 slope = weight.x*vec3(0.,dx.yx) + weight.y*vec3(dy.x,0.,dy.y)
                 + weight.z*vec3(dz,0.);
      slope -= axis*dot(axis,slope);
      normal = normalize(normal + mat3(viewMatrix)*slope*(1.17-.52*growth));
    `)
}
const fields=paint('satoyama',1,4)
export const film=paint('noubi')
export const soil = new T.MeshLambertMaterial({ map: fields, vertexColors: true, side: T.DoubleSide })
// Distant planting comes from the same seven rows as the modelled beds.
// As the individual plants fade, the vegetables in the atlas take over.
soil.onBeforeCompile=shader=>{
  const coverage='varying float cover;\n'
  shader.vertexShader=coverage+'attribute float planted;\n'+shader.vertexShader.replace(
    '#include <begin_vertex>', '#include <begin_vertex>\ncover=planted;')
  shader.fragmentShader=coverage+shader.fragmentShader.replace('#include <map_fragment>',`
    vec2 cell = (.008+.484*abs(fract(.5*vMapUv)*2.-1.));
    vec3 earth=texture2D(map,cell).rgb;
    float aerial=cover*smoothstep(51.,89.,length(vViewPosition));
    vec3 greens=texture2D(map,cell+vec2(.5,0.)).rgb;
    diffuseColor.rgb *= mix(earth*vec3(1.63,2.1,2.47),greens*vec3(2.4,3.8,5.1),aerial);
  `)
}
// Slivers can have parallel derivatives. Fall back to facing the camera, as normalize(0) is NaN.
T.ShaderChunk.normal_fragment_begin = T.ShaderChunk.normal_fragment_begin.replace(
  'cross( fdx, fdy )', 'cross( fdx, fdy ) + vec3( 0., 0., 1e-12 )'
)
export const boulder = new T.MeshLambertMaterial({ map: stone, flatShading: true })
export const tsuta = paint('tsuta', 1, 4)
export const ajisai = paint('ajisai', 1, 4)
export const flowers = paint('understory', 1, 1)
export const sunflowerViews = paint('helianthus-views', 1, 1)
export const sunflowerSurface = paint('helianthus-surface', 1, 1)
sunflowerSurface.colorSpace = T.NoColorSpace
export const sunflowerParts = paint('helianthus', 1, 2)
export const seedHeads = paint('maturity', 1, 2)
export const vergeArt = paint('tufts', 1, 2)
export const weeds = paint('yomogi', 1, 2)
export const fieldArt = paint('pasture', 1, 2)
export const weathered = new T.MeshLambertMaterial({ map: paint('stain'), flatShading: true })
// The same film of road dust and weathering crosses concrete
// bridge posts and poles. Project in metres so narrow beams keep their grain.
weathered.onBeforeCompile = shader => {
  shader.vertexShader = shader.vertexShader.replace(
    '#include <uv_vertex>',
    `
    #include <uv_vertex>
    vec3 scale = vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
    vec3 p = position * scale;
    vMapUv = (abs(normal.y)>.5 ? p.xz : (abs(normal.x)>.5 ? p.zy : p.xy))*.45 + instanceMatrix[3].xz;
  `
  )
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <map_fragment>',
    `
    #include <map_fragment>
    diffuseColor.rgb *= vec3(2.15,2.22,2.35);
  `
  )
}
// Painted sheet steel shares the stain map with the posts. Leave the
// upper panels smooth and accumulate road grit at the bottom seam.
export const enamelPaint = new T.MeshPhongMaterial({
  map: weathered.map,
  specular: 0x42413e,
  shininess: 21
})
enamelPaint.onBeforeCompile = shader => {
  shader.vertexShader = 'varying float panelHeight;\n' + shader.vertexShader.replace(
    '#include <uv_vertex>',
    `
      #include <uv_vertex>
      panelHeight = uv.y;
      vMapUv = uv * .64 + fract(instanceMatrix[3].xz);
    `
  )
  shader.fragmentShader = 'varying float panelHeight;\n' + shader.fragmentShader.replace(
    '#include <map_fragment>',
    `
      vec3 stain = texture2D(map, vMapUv).rgb * vec3(2.15,2.22,2.35);
      float rim = 1. - smoothstep(.015,.16,panelHeight);
      float dirt = .11 + rim * .57 + .27*(1.-smoothstep(.2,.52,stain.r));
      diffuseColor.rgb *= mix(vec3(1.),stain,dirt)*(1.-.24*rim);
    `
  )
}
export const shrineAtlas = paint('shrine', 1, 8)
export const shrineRelief = normalTile('shrine')
export const waysideAtlas = paint('wayside', 1, 8)
export const waysideSurface = surfaceTile('wayside')

export function preloadScene(signal: AbortSignal) {
  return preloadAssets([...Object.values(models), ...Object.values(finishes), ...artwork.values()], signal)
}

// Decode only when entering the world. Keep the same bytes for the HTML
// image fallback on browsers that cannot decode a tile with createImageBitmap.
async function decodeTile(blob: Blob) {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob, {
        imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none'
      })
    } catch { /* Try the browser's image decoder below. */ }
  }
  const url = URL.createObjectURL(blob)
  try {
    return await new T.ImageLoader().loadAsync(url)
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function uploadArtwork(renderer:T.WebGLRenderer, progress:(fraction:number)=>void){
  let uploaded=0
  const sources = new Set([...arrays.values()].flat())
  await Promise.all(Array.from(artwork, async ([map, url]) => {
    map.image = await decodeTile(await assetBlob(url))
    map.flipY = map.image instanceof HTMLImageElement
    map.needsUpdate = true
    if(!sources.has(map))renderer.initTexture(map)
    progress(++uploaded/artwork.size)
  }))
  const fillArrays=()=>{
    for (const [pair,layers] of arrays) {
      // Size the immutable storage from the decoded artwork. A partial
      // tile would leave an uninitialised border in every smaller mip.
      const { width, height } = layers[0].image
      for (const layer of layers) {
        if (layer.image.width !== width || layer.image.height !== height)
          throw new Error(`${layer.name} must match ${pair.name} (${width} × ${height})`)
      }
      pair.image.width = width
      pair.image.height = height
      // Each copy would otherwise regenerate the entire array, including
      // the layers that haven't been uploaded yet.
      pair.mipmapsAutoUpdate = false
      pair.needsUpdate=true
      renderer.initTexture(pair)
      layers.forEach((source,layer)=>{
        // ImageBitmaps were flipped at decode. In the HTML image fallback,
        // let Three flip on its regular 2D upload before the array copy.
        if(source.flipY)renderer.initTexture(source)
        pair.mipmapsAutoUpdate = layer === layers.length - 1
        renderer.copyTextureToTexture(source,pair,null,new T.Vector3(0,0,layer))
        if(source.flipY)source.dispose()
      })
    }
  }
  fillArrays()
  renderer.domElement.addEventListener('webglcontextrestored',fillArrays)
}

// The static landscape excludes the moving vehicle. Project a
// separate small mask from the actual car, reusing its wheel and body meshes.
export function carShadow(car: T.Object3D, sun: T.Vector3) {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-3.4, 3.4, 3.4, -3.4, 0.1, 18)
  const white = new T.MeshBasicMaterial({ side: T.DoubleSide })
  const offset = sun.clone().normalize().multiplyScalar(9)
  const direction = new T.Vector3()
  const lastDirection = new T.Vector3()
  const chassis = car.getObjectByName('Chassis')!
  const lastTilt = new T.Quaternion()
  let lastHeight = 0
  car.traverseVisible(part => {
    if (!(part instanceof T.Mesh && part.userData.silhouette)) return
    const copy = new T.Mesh(part.geometry, white)
    copy.matrixAutoUpdate = false
    copy.matrix = part.matrixWorld
    scene.add(copy)
  })
  return (renderer: T.WebGLRenderer) => {
    if (!car.visible) {
      carSpace.makeTranslation(10000, 10000, 10000)
      return
    }
    car.updateMatrixWorld()
    carSpace.copy(car.matrixWorld).invert()
    // The projected UVs are in car space. Translation moves the cached
    // mask exactly. Redraw it when sun or suspension motion can shift an
    // edge by roughly half a texel (6.8 world units across 384 texels).
    direction.copy(offset).transformDirection(carSpace)
    if (direction.distanceToSquared(lastDirection) < 0.003 ** 2 &&
        chassis.quaternion.angleTo(lastTilt) < 0.003 &&
        Math.abs(chassis.position.y - lastHeight) < 0.006) return
    lastDirection.copy(direction)
    lastTilt.copy(chassis.quaternion)
    lastHeight = chassis.position.y
    camera.position.copy(car.position).add(offset)
    camera.lookAt(car.position)
    renderer.setRenderTarget(silhouette)
    renderer.render(scene, camera)
    renderer.setRenderTarget(null)
    shadowProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(car.matrixWorld)
    chassisToShadow.multiplyMatrices(shadowProjection, chassis.matrix)
  }
}

export function groundLighting(shader: T.WebGLProgramParametersWithUniforms) {
  groundAmbient(shader)
  shader.uniforms.carSpace = { value: carSpace }
  shader.uniforms.silhouette = { value: silhouette.texture }
  shader.uniforms.shadowProjection = { value: shadowProjection }
  const varying = 'varying vec3 carPoint;\n'
  shader.vertexShader =
    varying +
    'uniform mat4 carSpace;\n' +
    shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
    carPoint = (carSpace * modelMatrix * vec4(transformed, 1.)).xyz;`
    )
  shader.fragmentShader =
    varying +
    'uniform mat4 carSpace; uniform sampler2D silhouette; uniform mat4 shadowProjection;\n' +
    shader.fragmentShader
      .replace(
        '#include <opaque_fragment>',
        `
      if (abs(carPoint.y) < 1. && dot(carPoint.xz, carPoint.xz) < 20.) {
        vec2 p = abs(carPoint.xz);
        float contact = length(max(p - vec2(.69,1.98),0.));
        float tire = length((p - vec2(.74, 1.3325)) * vec2(1.3, 1.));
        float occlusion = max(1.-smoothstep(.0,.45,tire),1.-smoothstep(.035,.69,contact));
        outgoingLight = mix(outgoingLight,vec3(.003,.002,.003),occlusion);
      }
      #include <opaque_fragment>`
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
      // Include the full low-sun shadow on downhill grades.
      if (abs(carPoint.y) < 3. && dot(carPoint.xz, carPoint.xz) < 225.) {
        vec2 uv = .5 + .5*(shadowProjection*vec4(carPoint,1.)).xy;
        vec2 dx = vec2(.0036,0.);
        float shade = .25*(texture2D(silhouette,uv+dx).r+texture2D(silhouette,uv-dx).r+
                            texture2D(silhouette,uv+dx.yx).r+texture2D(silhouette,uv-dx.yx).r);
        reflectedLight.directDiffuse *= 1. - shade*(1.-smoothstep(121.,225.,dot(carPoint.xz,carPoint.xz)));
      }
        // Warm shafts of sun against cool open-sky fill under the trees.
        reflectedLight.directDiffuse *= vec3(1.09,1.06,1.04);
        reflectedLight.indirectDiffuse *= vec3(.98,1.,1.02);
      `
      )
}

// The shoulder and the terrain share a single wet shingle texture. Use a
// mirrored tile inside its atlas quadrant so the tyre tracks fade into it.
const shoreGLSL = `
  uniform sampler2D beach;
  vec3 shoreline(vec3 base, vec3 point, float shade, float noiseValue) {
    vec2 uv = mat2(.87,-.5,.5,.87)*point.xz*.336;
    vec2 cell = abs(fract(uv)*2.-1.);
    vec3 pebbles = texture2D(beach, vec2(.509,.009)+.482*cell).rgb;
    float dry = smoothstep(.105,.567,point.y+.091*(noiseValue-.3));
    float drift = 1.-smoothstep(.196,.896,point.y+.315*(noiseValue-.38));
    vec3 shingle = pebbles*vec3(1.,.98,.94)*(.92-.53*shade);
    return mix(base,shingle,.89*drift)*(.52+.48*dry);
  }
`

const yardGLSL=`
  uniform sampler2D yards;
  float yard(vec2 xz){
    return texture2D(yards,${surveyUV}).r;
  }
`

// The ribbon and height field carry the large-scale colour changes. Use
// the surface textures for fine detail, keeping the same lighting and shadows.
function terrainMaterial(road: boolean, river = false) {
  const material = new T.MeshLambertMaterial({
    map: gravel,
    vertexColors: true,
    side: T.DoubleSide
  })
  material.customProgramCacheKey = () => (road ? 'road' : river ? 'riverbank' : 'ground')
  material.onBeforeCompile = shader => {
    shader.uniforms.detail = { value: grass }
    // Keep tree shade continuous across the edges of cuttings and paths.
    // The path UVs follow the ribbon, so sample litter in world space.
    shader.uniforms.patchMap = { value: bed }
    shader.uniforms.vergeTiles = { value: vergeTiles }
    shader.uniforms.canopyShade = { value: canopyShade }
    shader.vertexShader = 'varying vec3 slopeUV;\n' + shader.vertexShader.replace(
      '#include <uv_vertex>', `
        #include <uv_vertex>
        slopeUV = position / 7.;
        ${road ? '' : 'vMapUv = slopeUV.xz;'}`)
    shader.fragmentShader = shadeGLSL + vergeGLSL +
      'varying vec3 slopeUV; uniform sampler2D patchMap;\n' + shader.fragmentShader
    if (!road) {
      shader.uniforms.yards={value:yardMap}
      shader.uniforms.fields={value:fields}
      shader.uniforms.duff = { value: duff }
      shader.uniforms.sward = { value: pasture }
      shader.uniforms.beach = { value: margins }
      shader.fragmentShader =
        shoreGLSL + 'uniform sampler2D duff, sward, fields;\n' + shader.fragmentShader
    }
    shader.fragmentShader =
      'uniform sampler2D detail;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        road
          ? `
        vec2 groundXZ = slopeUV.xz*7.;
        float shade = shelter(groundXZ);
        float tussock = texture2D(patchMap,groundXZ*.086).r;
        float clover = texture2D(patchMap,groundXZ*.39).r;
        vec3 stone = vergeStone(groundXZ);
        vec3 soil = vergeSoil(stone,vergeLitter(groundXZ),shade,tussock,clover);
        vec3 fines = texture2D(map,groundXZ*.31,-.5).rgb;
        // Larger fragments are still visible across the shallow dip
        // beyond the shoulder, where the fine grit filters away.
        vec3 chips = texture(vergeTiles,vec3(mat2(.14,.08,-.08,.14)*groundXZ,0.),-.55).rgb;
        vec3 weeds = texture2D(detail,groundXZ*.53).rgb;
        float across = abs(vMapUv.x-.5);
        float shoulder = smoothstep(.26,.49,across+.13*(clover-.5)+.07*(tussock-.5));
        float wheel = 1.-smoothstep(.018,.108,abs(across-.18)+.053*(tussock-.5));
        float junction = 1.-smoothstep(6.7,10.4,vColor.a*${vergeRange}.+1.6*(tussock-.5));
        // Two shallow worn lines merge into loose stone at the junction.
        vec3 packedEarth = max(vec3(.035),1.22*fines-.103)*vec3(.96,.97,1.04);
        packedEarth *= (.85+.31*clover+.27*wheel)*(1.-.49*shade);
        float wear = (.15+.55*wheel+.26*clover)*(1.-shoulder)*(1.-junction);
        diffuseColor.rgb = mix(soil,packedEarth*vColor.rgb,wear);
        float rubble = (1.-junction)*(1.-.77*wheel);
        diffuseColor.rgb *= 1.+rubble*clamp(2.4*(chips.g-.34),-.56,.92);
        diffuseColor.rgb = mix(diffuseColor.rgb,weeds*vec3(.49,.61,.41)*(1.-.5*shade),
          shoulder*shoulder*(1.-junction)*(.27+.66*tussock));
      `
          : `
        vec3 n = abs(normalize(cross(dFdx(slopeUV),dFdy(slopeUV))));
        float bank = 1. - smoothstep(.47,.87,n.y);
        vec2 face = vec2(n.x > n.z ? slopeUV.z : slopeUV.x, slopeUV.y);
        vec2 groundXZ = slopeUV.xz*7.;
        float shade = shelter(groundXZ);
        vec3 floorTile = vergeLitter(groundXZ);
        floorTile = mix(floorTile,texture(vergeTiles,vec3(face*1.48,1.)).rgb,bank);
        vec3 grass = texture2D(detail, mat2(1.48,.93,-.93,1.48)*vMapUv).rgb;
        vec3 dirt = texture2D(map, vMapUv * 2.15).rgb;
        dirt = max(vec3(.035),dirt*1.95-.25);
        float lawn = smoothstep(-.04, .065, vColor.g - vColor.r);
        vec3 pasture = grass * vec3(2.06,2.1,6.1) + vec3(.046,.052,.18);
        // Break up the repeated grass tile across open slopes. Broad dry
        // swathes and pockets of deeper green persist past the last blades.
        float dryness = texture2D(patchMap,groundXZ*.009).r;
        float tussock = texture2D(patchMap,groundXZ*.086).r;
        float clover = texture2D(patchMap,groundXZ*.39).r;
        float straw = smoothstep(.31,.83,dryness+.51*(tussock-.5)+.28*(clover-.5));
        pasture *= mix(vec3(.56,.78,.85),vec3(1.21,1.03,.82),straw)*(.51+.49*tussock+.46*clover);
        // A larger footprint keeps individual tufts legible beyond the
        // geometric blades. Distort low frequencies to hide repeating clumps.
        vec2 rootsUV = mat2(.038,.023,-.023,.038)*groundXZ+.072*vec2(dryness,tussock);
        float blades = texture2D(sward,rootsUV,-.37).g;
        float distant = smoothstep(18.,74.,length(vViewPosition));
        pasture *= mix(1.,clamp(.19+3.51*blades,.48,1.68),.34+.48*distant);
        // Patchy spring grass between the houses stays green from above,
        // under the sparse tips that show above the closely cut lawn.
        float village = (1.-smoothstep(191.,244.,abs(slopeUV.x*7.-384.)))
                         *smoothstep(558.,626.,slopeUV.z*7.);
        pasture *= mix(vec3(1.),vec3(.69,1.04,.84),village);
        // Fern colonies, wet moss and leaf litter extend through the
        // shade of a stand, with broken borders around individual trees.
        vec2 mossUV = mat2(.69,-.72,.72,.69)*(slopeUV.xz+n.xz*slopeUV.y);
        vec3 moss = texture2D(duff,mossUV,-.35).rgb;
        float damp = smoothstep(.34,.81,.64*tussock+.37*clover+.08*bank+.23*(moss.g-.1));
        vec3 litter = floorTile * vec3(5.23,3.39,11.9) + vec3(.022,.02,.036);
        litter = mix(litter,moss*vec3(1.81,2.37,8.1),.093+.84*damp);
        float cover = smoothstep(.12,.77,shade+.59*bank+.35*(tussock-.5)+.24*(clover-.5));
        vec3 growth = mix(pasture,litter,cover);
        // Moist north faces, dry grass on the brows of the terraces.
        // Sample a second projection on steep faces to avoid vertical streaks.
        if (bank > .01) {
          vec3 roots = texture2D(detail, mat2(.96,-1.47,1.47,.96)*face).rgb;
          growth = mix(growth,roots*vec3(1.37,1.57,5.3),bank*(.7-.41*shade));
        }
        diffuseColor.rgb *= mix(dirt * vec3(1.76,2.53,4.35),growth,lawn) * (1.-.37*shade);
        if (slopeUV.z>125. && slopeUV.x<82. && slopeUV.y<.14) {
          diffuseColor.rgb = shoreline(diffuseColor.rgb, slopeUV*7., shade, dirt.r);
        }
      `
      )
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `
      #include <lights_fragment_end>
      reflectedLight.indirectDiffuse *= 1.-.07*shade;
    `)
    if (road) {
      // Vertex tint is already applied to the worn path, leaving the
      // common gravel at the mouth independent of the lane colour.
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <color_fragment>', '')
        .replace('#include <normal_fragment_maps>', `
          normal = normalize(normal - .024*surfaceGradient(vViewPosition,normal,mix(stone.g,fines.g,wear)));
          if (across > .481+.095*(clover-.5)+.066*(stone.g-.21)) discard;
        `)
    } else {
      shader.fragmentShader=shader.fragmentShader
        .replace('#include <normal_fragment_maps>', `
          float height = mix(grass.g,moss.g,cover);
          vec3 roots = surfaceGradient(vViewPosition,normal,height)*.041*lawn;
          vec3 grains = -.024*surfaceGradient(vViewPosition,normal,stone.g);
          normal = normalize(normal + mix(roots,grains,loose));
        `)
        .replace('void main() {',yardGLSL+'void main() {')
        .replace('#include <color_fragment>', `
          diffuseColor.rgb *= vColor.rgb;
          vec2 lot = groundXZ;
          vec3 stone = vergeStone(lot);
          vec3 soil = vergeSoil(stone,floorTile,shade,tussock,clover);
          float drift = 2.8*(tussock-.5)+1.4*(clover-.5)-1.5*(stone.g-.24);
          float distanceToRoad = vColor.a*${vergeRange}.;
          float loose = 1.-smoothstep(6.65,8.65,distanceToRoad+clamp(drift,-1.45,.48));
          // The lookout has a broad trampled centre with small pockets
          // of regrowth around the perimeter and between the bushes.
          vec2 rim = lot - vec2(460.,154.);
          if (abs(rim.x)<27. && abs(rim.y)<14.) {
            float edge = max(length(rim*vec2(.55,1.))-11., rim.y-9.9);
            float worn = 1.-smoothstep(-2.2,1.35,edge+drift);
            float swept = smoothstep(7.,12.,distanceToRoad)*smoothstep(.19,.8,clover+.34*(tussock-.5));
            soil = mix(soil,max(vec3(.04),dirt*.64)*vec3(.91,.97,1.08)*(1.-.44*shade),.66*swept);
            loose = max(loose,worn);
          }
          if(abs(lot.x-894.)<43. && abs(lot.y-144.)<32.) {
            // Unsorted gravel swept out of the loading bays, with islands
            // of weeds where the packed earth gives way to the verge.
            float millPatch = texture2D(patchMap,lot*.36).r;
            vec3 grit = texture2D(beach,.013+.472*abs(fract(lot*.18)*2.-1.)).rgb;
            float wear = 1.-smoothstep(-.05,.08,vColor.g-vColor.r+.059*(millPatch-.5));
            float border = max(abs(lot.x-894.)-36.,abs(lot.y-144.)-25.);
            vec3 dust = mix(grit*vec3(1.47,1.41,1.37), dirt*1.25, .48+.38*(millPatch-.5));
            diffuseColor.rgb = mix(diffuseColor.rgb, dust*(1.-.67*shade),
              .84*wear*(1.-smoothstep(0.,6.,border)));
          }
          if(lot.x>746. && lot.x<1345. && lot.y>343. && lot.y<851.){
            float plot = yard(lot);
            if(plot>.015){
              vec3 grit = texture2D(beach,.012+.476*abs(fract(lot*.21)*2.-1.)).rgb;
              vec3 earth = texture2D(fields,vec2(.508)+.484*abs(fract(lot*.102)*2.-1.)).rgb;
              float wear = smoothstep(.19,.87,plot+.65*(clover-.48)+.22*(tussock-.5)+.47*(grit.g-.22));
              vec3 swept = mix(earth*vec3(1.34,1.29,1.22),grit*1.18,.28+.26*clover);
              diffuseColor.rgb = mix(diffuseColor.rgb,swept*(1.-.39*shade),wear);
            }
          }
          if(village>0. && lot.y<917.){
            float plot=yard(lot);
            float rough=texture2D(patchMap,lot*.042).r;
            float tuftNoise=texture2D(patchMap,lot*.213).r;
            vec2 f=abs(fract((lot+2.7*rough)*.066)*2.-1.);
            vec3 grassland=texture2D(fields,vec2(.008,.508)+.484*f).rgb;
            vec3 apron=texture2D(fields,vec2(.508)+.484*abs(fract(lot*.102)*2.-1.)).rgb;
            float wear = smoothstep(.16,.88,plot+.75*(tuftNoise-.5)+.46*(dirt.g-.21));
            float lush=smoothstep(.15,.83,rough*.63+tuftNoise*.47)*lawn;
            float confidence=village*(1.-smoothstep(893.,917.,lot.y));
            vec3 varied=mix(diffuseColor.rgb,grassland*vec3(.87,.86,.92)*(1.-.49*shade),
              .27+.44*lush);
            vec3 yardColor=mix(varied,apron*vec3(1.18,1.19,1.16)*(1.-.53*shade),wear);
            diffuseColor.rgb=mix(diffuseColor.rgb,yardColor,confidence);
          }
          diffuseColor.rgb = mix(diffuseColor.rgb,soil,loose);
        `)
    }
    if (river) {
      shader.uniforms.riverGravel = { value: riverGravel }
      shader.uniforms.skylight = skylight
      const margin = 'varying vec2 margin;\n'
      shader.vertexShader = margin + shader.vertexShader.replace('slopeUV = position / 7.;',
        'slopeUV = position / 7.; margin = uv;')
      shader.fragmentShader = margin + gravelGLSL + 'uniform vec4 skylight;\n' + shader.fragmentShader
        .replace('#include <alphamap_fragment>',bankColor + '#include <alphamap_fragment>')
        .replace('#include <emissivemap_fragment>',bankLighting + '#include <emissivemap_fragment>')
    }
    groundLighting(shader)
  }
  return material
}
export const riverTerrain = terrainMaterial(false,true)
export const trackMaterial = terrainMaterial(true)
export const terrain = terrainMaterial(false)

// Two pale ribbons of compacted fines, aggregate pushed into the margins,
// weeds reclaiming the spine between them. The world UVs keep stones the
// same size on the four different widths of village lane.
export const cartTrack = new T.MeshLambertMaterial({
  map: gravel, normalMap: relief, normalScale: new T.Vector2(.51,.51),
  side: T.DoubleSide, vertexColors: true
})
cartTrack.onBeforeCompile = shader => {
  shader.uniforms.beach = { value: margins }
  shader.uniforms.aggregate = { value: shoulder }
  shader.uniforms.greenery = { value: grass }
  shader.uniforms.noiseMap = { value: bed }
  shader.uniforms.canopyShade = { value: canopyShade }
  const pos = 'varying vec3 lanePos; varying vec2 streetMargin;\n'
  shader.vertexShader = pos + 'attribute vec2 margin;\n' + shader.vertexShader.replace('#include <uv_vertex>', `
    #include <uv_vertex>
    lanePos = position; streetMargin = margin;
    vNormalMapUv = vMapUv*vec2(.21,1.);
  `)
  shader.fragmentShader = pos + shadeGLSL + shoreGLSL + 'uniform sampler2D aggregate, greenery, noiseMap;\n' +
    shader.fragmentShader.replace('#include <map_fragment>', `
      vec2 worldXZ = lanePos.xz;
      float patchValue = texture2D(noiseMap,worldXZ*.13).r;
      vec3 stone = texture2D(aggregate, worldXZ*.57).rgb*.8;
      float outwards = abs(vMapUv.x)/streetMargin.x;
      float verge = smoothstep(.69,1.02,outwards+.16*(patchValue-.5));
      float coverage = min(1.0-outwards,streetMargin.y*.5);
      if (coverage < .012+.28*(stone.g-.21)+.096*(patchValue-.45)) discard;
      float center = vMapUv.x + .09*sin(vMapUv.y*1.76)+.13*(patchValue-.5);
      float tyre = 1.-smoothstep(.06,.46,abs(abs(center)-1.)+.11*(patchValue-.5));
      float spine = 1.-smoothstep(.07,.6,abs(center)+.31*(stone.r-.2));
      // Foot traffic leaves one polished trail down a garden path.
      // The four cart tracks are wider, with weeds between the ruts.
      if(streetMargin.x<1.6){
        tyre=1.-smoothstep(.04,.69,abs(center)+.24*(patchValue-.45));
        spine=0.;
        verge=smoothstep(.48,1.,outwards+.32*(patchValue-.5));
      }
      float roots = clamp(verge + spine*(.16+1.23*patchValue),0.,1.);
      vec3 hardpan = texture2D(map,worldXZ*.32,-.38).rgb;
      vec3 weeds = texture2D(greenery,worldXZ*.65).rgb;
      vec3 grit = mix(max(vec3(.02),hardpan*1.45-.14),stone,.65-.41*tyre);
      grit *= (.91+.26*tyre+.43*(patchValue-.5))*vec3(1.,.96,.89);
      vec3 growth = weeds*vec3(.65,1.02,.52);
      float grassMask = 1.-smoothstep(893.,907.,worldXZ.y);
      float shade = shelter(worldXZ);
      diffuseColor.rgb *= mix(grit,growth,roots*grassMask)*(.99-.46*shade);
      if (lanePos.y<.98 && worldXZ.y>875.) {
        diffuseColor.rgb = shoreline(diffuseColor.rgb,lanePos,shade,stone.r);
      }
    `)
  groundLighting(shader)
}

// Circuit UVs are lateral offset and distance along the route in map units.
// Project loose stones and pavement in world space to avoid stretching at
// hairpins and keep the village pavement continuous across the lap boundary.
export const roadReflection = surroundings
export const roadMaterial = new T.MeshLambertMaterial({
  map: wheelPaths,
  normalMap: wheelRelief,
  vertexColors: true,
  side: T.DoubleSide
})
roadMaterial.onBeforeCompile = shader => {
  roadLighting(shader)
  shader.uniforms.roadReflection = roadReflection
  shader.uniforms.skylight = skylight
  shader.uniforms.rearLight = rearLight
  shader.uniforms.exhaustLight = exhaustLight
  shader.uniforms.hardSurfaces = { value: hardSurfaces }
  shader.uniforms.looseSurfaces = { value: looseSurfaces }
  shader.uniforms.tireWindow = { value: tireWindow }
  shader.uniforms.vergeTiles = { value: vergeTiles }
  const tiles = { asphaltSurface, asphalt, patches, bed, clay, tireField: tireField.texture }
  for (const [name, value] of Object.entries(tiles)) shader.uniforms[name] = { value }
  shader.uniforms.canopyShade = { value: canopyShade }
  const varyings = 'varying vec4 vWear; varying vec3 vGround; varying float wetness;\n'
  shader.vertexShader =
    varyings +
    'attribute vec4 wear; attribute float water;\n' +
    shader.vertexShader.replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>
     vWear = wear;
     wetness = water;
     vGround = position;`
    )
  shader.fragmentShader =
    shadeGLSL +
    varyings +
    'uniform highp sampler2DArray hardSurfaces, looseSurfaces; uniform vec3 tireWindow; uniform vec4 skylight; uniform float rearLight, exhaustLight; uniform samplerCube roadReflection; uniform sampler2D ' +
    Object.keys(tiles).join(', ') +
    ';\n' + gravelRelief + vergeGLSL +
    shader.fragmentShader
      .replace('#include <normal_fragment_begin>', '')
      .replace(
        '#include <map_fragment>',
        `
      #include <normal_fragment_begin>
      // Let the compiler eliminate gravel tracing, puddles, deck
      // joints and their samplers on wholly asphalt draw ranges.
      #ifdef PAVED_ONLY
        const float asphaltMix = 1.;
        const float bridgeDistance = -10.;
      #else
        float asphaltMix = vWear.z;
        float bridgeDistance = vWear.w;
      #endif
      float x = vMapUv.x;
      float s = vMapUv.y;
      float edge = abs(x);
      float track = x - vWear.x;
      float intensity = vWear.y;
      vec2 world = vGround.xz;
      // Ruts wind through loose aggregate. Wider, darker bands mark
      // earlier passes, with a more polished line where tires overlap.
      float hollow = texture2D(bed,world/17.).r;
      // The village fills most of the view with dry asphalt. Skip the
      // gravel, silt and puddle samples except on mixed surface sections.
      bool sealed = asphaltMix > .999;
      float scuff = texture2D(bed,vec2(x*.34,s*.087)).r;
      float patchiness = (hollow-.5)*.49;
      float forest = (1.-smoothstep(392.,515.,world.x))*(1.-smoothstep(455.,560.,world.y));
      float gravelArea = 1.-smoothstep(.15,.83,asphaltMix);
      float damp = wetness*gravelArea;
      float canopy = shelter(world);
      float drift = track + .17*(scuff-.5);
      float wheels = abs(drift) - .97 - .045*sin(.47*s+sign(drift));
      float worn = 1.-smoothstep(.055,.54,abs(wheels)+.19*(scuff-.5));
      float cut = 1.-smoothstep(.025,.17,abs(abs(wheels)-.14)+.087*patchiness);
      // A second shallower pass wanders in and out of the worn line.
      float stray = wheels + .32*sin(.193*s+x)+.23*sin(.39*s-2.1*x);
      float glazeLine = 1.-smoothstep(.035,.18,abs(stray)+.115*(scuff-.5));
      float edgePass = abs(abs(x+.4*vWear.x+.35*sin(.095*s))-1.68);
      float slide = 1.-smoothstep(.05,.46,edgePass+.35*patchiness);
      vec2 rutUV = vec2(.558+track*.267+.021*sin(.37*s+x),s*.269+.014*sin(2.*x));
      vec3 stones = vergeStone(world);
      float spill = edge-.43*sign(x)*vWear.x + 2.7*patchiness + .37*sin(.42*s+x);
      float bank = smoothstep(3.43,5.84,spill);
      float grit = sealed ? .15 : .62*texture2D(map,vec2(x*.64,s*.544),-.34).g;
      float traffic = clamp((worn+.42*slide+.31*cut+.32*glazeLine)*(.52+.53*intensity),0.,1.);
      float sediment = sealed ? .5 : texture2D(bed,vec2(x*1.14,s*.39)+patchiness*.063).r;
      float shoulderCut = abs(wheels)+.16*(sediment-.5)+.27*(grit-.14);
      float trough = 1.-smoothstep(.054,.265,shoulderCut);
      float ridge = (1.-smoothstep(.025,.185,abs(shoulderCut-.315)))*(.3+sediment);
      float churn = clamp(.64+.92*patchiness+.44*(scuff-.5)+.42*intensity,0.,1.);
      // Silt collects in wheel channels, hollows and the toes of the banks.
      // Let compacted gravel show through on exposed crests and field roads.
      float retention = .34*(hollow-.5)+.26*(scuff-.5)+.13*canopy+.12*(sediment-.5);
      float mud = gravelArea*smoothstep(.31,.82, damp+retention+.11*traffic+.095*bank-.2*(grit-.16));
      vec2 clayUV = vec2(.506+.33*track+.028*sin(.31*s+x),s*.268+.014*sin(x*3.1));
      // A second scale of broken wheel cuts modulates both base tiles.
      // XY is slope, B fine occlusion, A height. Limit travel at
      // grazing angles so individual stones never slide along the road.
      vec4 cuts = vec4(.5);
      vec2 scarUV = vec2(.5+track*.267+.042*sin(.29*s+x),s*.169+.042*sin(1.37*x+.19*s));
      float nearRoad = 1.-smoothstep(13.,29.,length(vViewPosition));
      // Retain a little more of the fine mip under the chase camera.
      // Keep the full footprint at distance to avoid sparkling on bends.
      float footprint = 1.-.23*nearRoad;
      vec2 scarDx = footprint*dFdx(scarUV), scarDy = footprint*dFdy(scarUV);
      vec2 rutDx = footprint*dFdx(rutUV), rutDy = footprint*dFdy(rutUV);
      vec2 clayDx = footprint*dFdx(clayUV), clayDy = footprint*dFdy(clayUV);
      float dry = gravelArea*(1.-smoothstep(.24,.57,damp))*(1.-smoothstep(.08,.72,mud))
                * (1.-smoothstep(-10.,-5.,bridgeDistance))*(1.-smoothstep(10.,23.,length(vViewPosition)));
      float shadeGravel = 0.;
      float scatter = smoothstep(.37,.71,.67*scuff+.33*sediment+.63*patchiness);
      float pile = clamp(.16+.67*scatter+.54*ridge+.39*bank-.51*traffic,.08,1.08);
      if (!sealed && bridgeDistance<3. && nearRoad>0.) {
        // Only mixed ground needs both layers. Keep the derivatives
        // independent of the height lookup to avoid flicker at speed.
        float blend = smoothstep(.08,.92,mud);
        vec3 ray = vViewPosition*tbn;
        float depth = dry*pile*.046;
        float mip = 0.;
        if (depth>.004) {
          // Filter the height trace over half the long axis of the pixel.
          float res = .5*float(textureSize(looseSurfaces,0).x);
          mip = max(0.,.5*log2(max(dot(scarDx,scarDx),dot(scarDy,scarDy))*res*res));
          // Loose stone heaps stand highest between the compacted lanes
          // and along the verge. Follow the eye ray with the fines too.
          vec2 viewSlope = ray.xy/max(.32*length(ray),ray.z);
          vec2 offset = traceGravel(scarUV,viewSlope*vec2(.267,.169)*(depth-.004),mip);
          scarUV += offset;
          rutUV += offset*vec2(1.,1.59);
        }
        vec4 dryCuts = blend<1. ? textureGrad(looseSurfaces,vec3(scarUV,2.),scarDx,scarDy) : cuts;
        if (depth>.008) {
          vec3 toSun = directionalLights[0].direction*tbn;
          shadeGravel = smoothstep(.008,.028,depth)*gravelShadow(scarUV,dryCuts.a,toSun,depth,mip);
        }
        vec4 softCuts = blend>0. ? textureGrad(looseSurfaces,vec3(scarUV,3.),scarDx,scarDy) : cuts;
        cuts += (mix(dryCuts,softCuts,blend)-.5)*nearRoad*(1.-smoothstep(-2.,3.,bridgeDistance));
        vec2 shift = ray.xy/max(.35*length(ray),ray.z) * ((cuts.a-.5)*(.004+.008*mud))*(1.-dry);
        rutUV += shift;
        clayUV += shift;
      }
      vec3 fines = sealed ? vec3(0.) : textureGrad(map,rutUV,rutDx,rutDy).rgb;
      float chipsMask = smoothstep(.109,.54,abs(stones.r-.23)+bank*.36+.29*scuff-.19*traffic+.19*ridge);
      vec3 chips = stones * vec3(.83,.82,.84);
      vec3 dirt = mix(max(vec3(.022),1.15*fines-.059)*vec3(1.1,1.04,.96), chips, chipsMask*.92);
      dirt *= (.76+1.47*grit) * (1.06+.83*patchiness)*(1.-(.12+.34*scuff)*traffic);
      // Suppress baked speckle where the actual relief catches the sun.
      dirt = mix(dirt, .76*dirt+.24*vec3(.205,.172,.143)*(1.-.33*traffic),dry);
      // Fine dust on protected ground, warmer exposed aggregate in the cuts.
      dirt *= mix(vec3(1.26,1.085,.85),vec3(.75,.85,.96),scuff);
      bool hasClay = mud>0. || bridgeDistance>-9.;
      vec3 soil = hasClay ? textureGrad(clay,clayUV,clayDx,clayDy).rgb : vec3(0.);
      float clods = smoothstep(.015,.118,soil.g);
      vec3 loam = soil*vec3(1.43,1.56,1.72)*(.74+1.32*grit);
      loam *= (.75+.37*scuff+.27*clods)*mix(vec3(1.23,1.04,.87),vec3(.79,.81,.9),hollow);
      // Crumbled edges dry first. Break up clay with exposed pieces of
      // ballast instead of darkening all the aggregate by the same amount.
      loam *= 1.08+.54*(sediment-.5);
      float gravelTip = smoothstep(.17,.33,grit+.066*ridge+.044*(sediment-.5));
      loam = mix(loam,stones*vec3(.78,.56,.39),gravelTip*(.24+.32*ridge));
      dirt = mix(dirt,loam,mud*.94);
      vec3 litter = sealed ? vec3(0.) : vergeLitter(world);
      float leaves = smoothstep(3.17,5.97,spill+stones.r+1.5*(grit-.14));
      dirt = mix(dirt,litter*vec3(1.76,1.61,1.46),leaves*max(.31,forest));
      float waterline = .99*hollow+.69*scuff+.21*traffic+.12*cut+.09*slide
                      + .4*damp - .75*grit - .42*stones.r - .31*bank;
      vec4 silt = mud>0. ? textureGrad(looseSurfaces,vec3(clayUV,1.),clayDx,clayDy) : vec4(.5);
      waterline += churn*(.085*trough-.23*ridge)+.12*(sediment-.5)-.3*(cuts.a-.5);
      float pools = mud*smoothstep(1.01,1.23,waterline+.42*(.5-silt.a))*(1.-.17*clods);
      dirt *= (1.-.14*damp-.23*pools)*(1.-.26*canopy);
      float packedSoil = churn*(.33*trough+.22*glazeLine);
      dirt *= 1.-packedSoil*(.73+.37*mud);
      float cavities = (.51+churn*.46)*((cuts.b-.5)*1.08+(cuts.a-.5)*.83);
      dirt *= max(.26,1.+(1.-.88*pools)*cavities*mix(1.,.26+1.25*pile,dry));
      dirt *= 1.+ridge*churn*(.32+.51*(clods-.5)+1.49*(grit-.12));
      // Wind-dried gravel at the crest, with fine pale dust between the ruts.
      float crest = 1.-smoothstep(28.,54.,length((world-vec2(881.,155.))*vec2(.64,1.)));
      dirt = mix(dirt, (dirt*vec3(.87,.94,1.045) + vec3(.115,.114,.117)*(.61+grit)) *
        (1.-.12*traffic),crest);
      vec3 deck = dirt;
      // The road mesh carries the distance inside the nearest joint. The
      // concrete underneath the gravel starts sharply at the steel strip.
      // Fines carried over it thin out over several metres, faster in the
      // swept wheel paths and much more slowly in the lee of each curb.
      float depthOnDeck = bridgeDistance;
      float concrete = 0.;
      float dampFilm = 0.;
      vec4 slabProfile = vec4(.5);
      if (depthOnDeck > -9.) {
        float stain = texture2D(bed,world*.287).r;
        float scatter = texture2D(bed,world*1.63).r;
        float swept = saturate(.76*worn+.31*slide+.17*cut);
        float verge = smoothstep(3.83,5.86,edge+.41*patchiness+.42*(stain-.5));
        float scatterEdge = 5.1*(scuff-.5)+5.2*(stain-.5)+2.35*(scatter-.5)
                          + 3.1*(grit-.14)+1.35*(stones.g-.22);
        float carry = depthOnDeck + scatterEdge + 1.65*swept-2.85*verge;
        float exposed = smoothstep(-.4,4.4,carry);
        float dust = 1.-smoothstep(.0,12.,depthOnDeck+scatterEdge);
        concrete = smoothstep(-.65,.4,depthOnDeck)*mix(exposed,1.,.27);
        concrete *= 1.-.26*dust*(1.-swept);

        // A little slurry gets polished into the deck. Preserve the actual
        // grains and their relief in the deeper deposits beside the drains.
        float gutter = smoothstep(4.64,5.99,edge+.69*(stain-.5)+.53*(scatter-.5)+.47*patchiness);
        concrete *= 1.-.94*gutter;
        // A broken fringe of grit bridges the wet approach and the dry
        // slab. Pick out light aggregate through the darker mud film.
        float fringe = 1.-smoothstep(.2,8.5,abs(depthOnDeck)*clamp(1.+.12*scatterEdge,.56,1.56));
        fringe *= smoothstep(-9.,-5.,depthOnDeck);
        float shale = smoothstep(.34,.61,stones.r+.29*grit+.18*(scatter-.5));
        float scree = max(fringe*(.29+.71*shale)*(.94-.57*swept),
                          gutter*shale*.8*smoothstep(-3.,.5,depthOnDeck));
        dirt = mix(dirt,stones*vec3(.72,.72,.69),scree);
        // Dark, mossy fines in the lee of the curb. Scatter pushes the
        // toe of the deposit in and out along the run.
        float toe = smoothstep(5.36,5.87,edge+.44*(scatter-.5)+.47*(stain-.5));
        dirt = mix(dirt,litter*vec3(1.62,2.1,1.16),toe*smoothstep(-1.,1.,depthOnDeck)*.78);
        mud *= (1.-concrete)*(1.-scree);
        pools *= (1.-scree)*(1.-concrete)*(1.-smoothstep(-.4,2.4,depthOnDeck));
        // Transverse broom finish and staggered pours. Contrast against a
        // coarser mip isolates thin fractures from broad old repair patches.
        vec2 slabUV = vec2(x,-s)/6.7;
        slabUV.x += .347*floor((s+1.)/7.);
        slabProfile = texture(hardSurfaces,vec3(slabUV,1.));
        vec3 slab = sRGBTransferEOTF(texture(hardSurfaces,vec3(slabUV,0.),-.41)).rgb;
        vec2 fractureUV = vec2(x+.47*sin(s*.53),s+.24*sin(x*2.15))/vec2(12.,8.);
        float base = texture2D(patches,fractureUV,3.).r;
        float split = texture2D(patches,fractureUV,-.45).r;
        float cracks = smoothstep(.034,.12,base-split);
        float wash = smoothstep(.37,.69,.48*stain+.32*hollow+.27*scuff+.19*(scatter-.5)
                         +.18*(.5-slabProfile.a)+.19*verge+.13*dust);
        float rubbed = swept*smoothstep(.22,.85,stain+.27*cut+.08*scatter);
        float seam = abs(fract((s+1.+.037*(scatter-.5))/7.+.5)-.5)*7.;
        float aa = max(.01,fwidth(s));
        float lip = 1.-smoothstep(.02,.16+.12*stain,seam);
        float gap = (1.-smoothstep(.013,.013+aa,seam))*(.04/(.04+aa));
        float pores = smoothstep(.46,.79,.49*wash+.21*scatter+.68*(.5-slabProfile.a));
        deck = slab * vec3(.71,.797,.886) * (.91+1.44*patchiness);
        deck *= 1.-.43*wash-.13*rubbed-.16*verge;
        deck = mix(deck,stones*vec3(.62,.67,.71),.58*pores);
        deck = mix(deck,loam,.13*rubbed+.17*wash+.28*dust+.19*verge);
        // Runoff leaves streaks downhill and small, irregular islands of
        // dried sediment where tires break up the film.
        float runoff = texture2D(bed,vec2(.52*x,.121*s)+.18*stain).r;
        float residue = smoothstep(.55,.79,.51*runoff+.26*scuff+.4*scatter+.16*verge);
        deck = mix(deck, fines*vec3(.78,.74,.69), residue*(.29+.34*dust));
        deck *= 1.-.24*wash*smoothstep(.35,.8,runoff);
        deck *= (1.-.69*cracks)*(1.-.53*gap-.21*lip);
        deck *= 1.-.43*smoothstep(5.33,5.88,edge+.07*stain);
        dampFilm = wetness*concrete*wash*(.18+.21*dust+.14*rubbed+.11*lip);
        slabProfile.b = clamp(slabProfile.b-.33*dampFilm-.12*rubbed+.14*pores,.32,.94);
      }
      vec3 paved = dirt;
      if (asphaltMix > .01) {
        // Let the same worn aggregate chip the paint and show through the tar.
        vec2 paving = mat2(.85, .53, -.53, .85) * world;
        vec3 tar = texture2D(patches, (paving + .29 * sin(paving.yx * 1.25)) / vec2(10.2, 6.8)).rgb;
        vec3 fine = texture2D(asphalt, world / 3.1).rgb;
        // The centre of each lane is darker than the dusty outer shoulder.
        // Follow both traffic directions, with a second broad variation
        // in the aggregate to break up the repeating repair patches.
        float wheel = abs(abs(edge-2.51+.16*sin(.12*world.x))-1.02);
        float polished = 1.-smoothstep(.08,.57,wheel+.25*patchiness);
        float repair=smoothstep(.12,.29,tar.g+patchiness*.27);
        paved = mix(tar, fine, .43+.26*repair)*vec3(.865,.918,.975);
        paved *= 1. + .89*patchiness - polished*.18 + .21*smoothstep(3.9,5.6,edge);
        paved *= 1.-.17*canopy;
        // Dark, relatively new tar repairs pick up more glancing light.
        // Fine aggregate stays visible through the more weathered binder.
        float recoat = 1.-smoothstep(.078,.149,tar.g+.09*(fine.g-.12)+.077*patchiness);
        float fissure = 1.-smoothstep(.041,.096,tar.g);
        paved *= mix(vec3(1.07,1.105,1.12),vec3(.64,.678,.726),recoat)*(1.-(.25+.16*scuff)*fissure);
        paved *= .9 + .2*smoothstep(.04,.177,fine.g);
        paved *= .8 + .2*smoothstep(.04,.128,tar.r);
        // A second scale of broken paint makes the worn edge legible
        // even when a pixel covers dozens of stones. More traffic on
        // the centreline wears the yellow through to the bitumen.
        float wear = texture2D(bed,vec2(.76*x,s*.43)).r;
        float abrasion = tar.r+fine.r+.72*patchiness+.092*sin(paving.x*1.1+x);
        float peel = smoothstep(.216,.537,patchiness+.55*stones.g+.22*scuff+.26*(wear-.46));
        float center = 1.-step(2.,edge);
        float stripe = min(edge,abs(edge-5.))+.124*(fine.r-.15)+.041*peel+.016*(wear-.45);
        float pixel = max(.002, fwidth(x));
        float paint = 1. - smoothstep(.085 - .5 * pixel, .1 + .5 * pixel, stripe + .048 * patchiness);
        vec3 enamel = edge<2. ? vec3(.97,.516,.13) : vec3(.96,.91,.82);
        float intact=smoothstep(.123,.378,abrasion+.148*(wear-.48)-.058*center);
        paved = mix(paved, enamel, paint*intact*(.55+.24*scuff)*(1.-.86*peel));
        float erosion = edge + 1.31 * patchiness + .19 * sin(.93 * paving.x + x);
        // A fan of crushed rock and dirt washed up against the kerb.
        // Reuse the aggregate and the wear mask at the chipped white line.
        float gritEdge = erosion + .41*(wear-.5) + .43*(stones.g-.18);
        float berm = smoothstep(4.88,5.84,gritEdge);
        paved = mix(paved, chips*.79 + stones*.17, .9*berm);
        float stain = smoothstep(5.21,5.77,edge + .3*patchiness + .085*(wear-.5));
        paved *= 1.-stain*(.24+.32*scuff);
      }
      float joint = .85 * patchiness + .34 * (stones.r - .50);
      diffuseColor.rgb *= mix(dirt, deck, concrete);
      diffuseColor.rgb = mix(diffuseColor.rgb, paved, smoothstep(.32, .68, asphaltMix + joint));
    `
      )
      .replace(
        '#include <normal_fragment_maps>',
        `
      // R and G store compression and displaced material, B a short
      // travelling wave, A skidding rubber. Derive the slopes in world
      // metres, so a sliding tire can cut straight across the road UVs.
      vec2 local = (world-tireWindow.xy)*tireWindow.z;
      vec4 print = vec4(0.);
      vec2 furrowSlope = vec2(0.);
      if(tireWindow.z>0. && max(abs(local.x),abs(local.y))<.495) {
        vec2 uv = local+.5;
        float fade = 1.-smoothstep(.42,.495,max(abs(local.x),abs(local.y)));
        print = texture2D(tireField,uv)*fade;
        if(dot(print.rgb,vec3(1.))>.001) {
          vec3 relief = vec3(.96,-.63,-.52*pools);
          vec3 dx = textureOffset(tireField,uv,ivec2(1,0)).rgb - textureOffset(tireField,uv,ivec2(-1,0)).rgb;
          vec3 dz = textureOffset(tireField,uv,ivec2(0,1)).rgb - textureOffset(tireField,uv,ivec2(0,-1)).rgb;
          furrowSlope = vec2(dot(dx,relief),dot(dz,relief))*fade;
        }
      }
      float loose = gravelArea*(1.-concrete);
      // Finish the change of material before the terrain intersects
      // the outer row. Vary the inward spill, never the seam itself.
      float fringe = 0.;
      if (edge>3.45 && !sealed) {
        float drift = texture2D(bed,world*.086).r;
        float fleck = texture2D(bed,world*.39).r;
        float start = clamp(4.47+2.6*(drift-.5)+1.4*(fleck-.5)-1.5*(stones.g-.24),3.45,5.08);
        fringe = smoothstep(start,5.68,edge)*loose*(1.-smoothstep(-10.,-5.,bridgeDistance));
        vec3 roadside = vergeSoil(stones,litter,canopy,drift,fleck);
        diffuseColor.rgb = mix(diffuseColor.rgb,roadside,fringe);
      }
      vec3 grainSlope = -.024*surfaceGradient(vViewPosition,normal,stones.g);
      float press = print.r*loose;
      float lip = print.g*loose;
      float wake = print.b*pools;
      float shovel = press*(.93+.37*sediment+.63*(.5-silt.a));
      // Shear off pale dust on gravel, expose darker saturated clay in
      // the woods and push chunky, less polished material to either side.
      diffuseColor.rgb *= mix(vec3(1.),mix(vec3(.42,.34,.27),vec3(.26,.18,.13),mud),
                              saturate(shovel));
      diffuseColor.rgb *= 1.+lip*(.66+1.7*grit+.41*clods)-.66*print.a*(1.-loose);
      diffuseColor.rgb += lip*(.34+clods)*mix(vec3(.082,.069,.056),vec3(.062,.029,.012),mud);
      vec4 profile = asphaltMix>0. ? texture2D(asphaltSurface,world/3.1) : vec4(.5);
      if(concrete>0.)profile=slabProfile;
      // Asphalt is surveyed in world XZ. The earth follows the road's
      // changing tangent, including the mirrored boundaries of each tile.
      vec2 slope = profile.xy*2.-1.;
      if(concrete>0.)slope=vec2(-slope.y,slope.x);
      vec3 micro = mat3(viewMatrix)*vec3(slope.x,0.,slope.y);
      float rough = profile.b;
      float height = profile.a;
      if (!sealed && concrete<1.) {
        vec4 gritMap = mud<1. ? textureGrad(looseSurfaces,vec3(rutUV,0.),rutDx,rutDy) : vec4(.5);
        vec2 grain = (gritMap.rg*2.-1.)*(1.-2.*mod(floor(rutUV),2.));
        vec2 claySlope = (silt.rg*2.-1.)*(1.-2.*mod(floor(clayUV),2.));
        vec2 bump = mix(grain,claySlope,mud)*(.93-.36*traffic+.51*ridge+.46*lip);
        vec2 crumbled = (cuts.xy*2.-1.)*(1.-2.*mod(floor(scarUV),2.));
        bump *= 1.-.33*dry;
        bump += crumbled*mix(.58+.46*ridge+.28*mud,.95*pile,dry);
        bump *= 1.-.48*press;
        // Steep broken inner banks catch raking sunlight. Narrow flutes
        // run with the wheel paths, dissolving into clumps on either side.
        float wall = churn*(.48+.65*mud)*sign(drift)*sign(wheels);
        bump.x += wall*(.11*ridge-.16*(1.-smoothstep(.03,.16,abs(shoulderCut-.19))));
        bump.x += dry*wall*(.35*ridge-.44*(1.-smoothstep(.03,.17,abs(shoulderCut-.18))));
        bump.x += (.044+.057*mud)*sin(46.*drift+4.*sediment+grit)*traffic;
        float solid=max(asphaltMix,concrete);
        micro = mix(tbn*vec3(bump*(1.-.978*pools),0.),micro,solid);
        rough = mix(mix(gritMap.b,silt.b,mud),rough,solid);
        height = mix(mix(gritMap.a,silt.a,mud),height,solid);
      }
      rough = mix(clamp(rough-.09*traffic-.11*mud-.16*press+.14*lip,.24,1.),.105,pools);
      rough = min(1.,rough+.19*wake+.17*press*pools);
      diffuseColor.rgb *= 1.+(height-.5)*(.72+.16*loose)*(1.-pools)*(1.-fringe);
      micro = mix(micro,grainSlope,fringe);
      shadeGravel *= 1.-fringe;
      vec3 heave = mat3(viewMatrix)*vec3(furrowSlope.x,0.,furrowSlope.y);
      normal = normalize(normal + micro + heave*loose*(.31+.46*mud));
    `
      )
      .replace('#include <lights_fragment_end>', `
        #include <lights_fragment_end>
        reflectedLight.directDiffuse *= 1.-.82*shadeGravel;
      `)
      .replace(
        '#include <opaque_fragment>',
        `
      vec3 eye = normalize(vViewPosition);
      float glaze = pow(1.-saturate(dot(normal,eye)),4.)*(1.-fringe);
      vec3 reflected = transformDirectionByInverseViewMatrix(reflect(-eye,normal),viewMatrix);
      vec3 surroundings = sealed ? vec3(0.) : textureLod(roadReflection,reflected,6.2*rough).rgb;
      vec3 mist = vec3(.025,.034,.04) * smoothstep(-.05,.26,reflected.y);
      surroundings += mist;
      float film = mud*(.066+.21*traffic+.12*clods+.13*trough);
      float broken = pools*(.93-.62*press-.33*wake-.39*lip);
      float wet = (dampFilm + broken + film + press*mud*.19)*(1.-smoothstep(20.,62.,length(vViewPosition)))*(1.-fringe);
      vec3 halfRay = normalize(eye + directionalLights[0].direction);
      // GGX distribution with Schlick visibility for grains and standing water.
      float nh = saturate(dot(normal,halfRay));
      float nl = saturate(dot(normal,directionalLights[0].direction));
      float nv = saturate(dot(normal,eye));
      float alpha2 = max(.001,rough*rough*rough*rough);
      float k = .125*(rough+1.)*(rough+1.);
      float den = nh*nh*(alpha2-1.)+1.;
      float geometry = nl/(mix(nl,1.,k)*mix(nv,1.,k));
      float specular = .07958*alpha2*geometry/(den*den);
      float lit = smoothstep(.01,.14,reflectedLight.directDiffuse.g)*(1.-fringe);
      outgoingLight = mix(outgoingLight,surroundings,min(.93,wet*(.23+.72*glaze)));
      outgoingLight += vec3(1.,.94,.83)*min(3.,specular*.126)*lit;
      float alignment=1.-saturate(dot(skylight.xyz,reflected));
      float halo=exp(-alignment*81.)*(.54*wet+.29*mud)*(.25+.74*clods);
      float glint=exp(-alignment*3100.)*wet;
      outgoingLight+=lit*(.35+.65*skylight.w)*vec3(1.,.74,.41)*(.46*halo+glint*3.1);
      // On the wet road intersect the reflected ray with the rear fascia.
      // Surface slope breaks the inverted blue reflection into small streaks.
      vec3 bounce = mat3(carSpace)*reflected;
      float timeToPanel = (carPoint.z-2.28)/max(.01,-bounce.z);
      vec2 panel = carPoint.xy + bounce.xy*timeToPanel;
      float image = (1.-smoothstep(.76,1.,abs(panel.x))) *
         smoothstep(.05,.33,panel.y)*(1.-smoothstep(.8,1.26,panel.y)) * step(.0,timeToPanel);
      outgoingLight = mix(outgoingLight,vec3(.009,.027,.093),image*wet*.78);
      vec2 streak = vec2((abs(panel.x)-.64)*5.5,(panel.y-.7)*2.1);
      outgoingLight += vec3(1.75,.028,.004)*rearLight*wet*image*(.66+.85*grit)/(1.+lit*3.)/(1.+dot(streak,streak));
      if (exhaustLight > 0.) {
        // A short wash of warm light across the grains below the pipe.
        vec2 delta = (carPoint.xz-vec2(-.459,2.42))*vec2(4.5,3.6);
        float falloff = 1.+dot(delta,delta);
        outgoingLight += diffuseColor.rgb*vec3(.48,.14,.03)*exhaustLight/(falloff*falloff);
      }
      outgoingLight += vec3(.035,.035,.037)*glaze*(.23+mud*(.27+.54*traffic));
      // Cavity occlusion and light scattered at a foaming wave crest.
      outgoingLight *= 1.-.39*press*(1.-.55*pools);
      outgoingLight += vec3(.13,.105,.079)*wake*(.34+clods+lit);
      #include <opaque_fragment>
    `
      )
  groundLighting(shader)
}

export const pavedRoad = roadMaterial.clone()
pavedRoad.defines = { PAVED_ONLY: 1 }
pavedRoad.onBeforeCompile = roadMaterial.onBeforeCompile
