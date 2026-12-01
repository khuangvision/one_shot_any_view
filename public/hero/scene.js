// Native geometry: an eight-second reveal, then a static scene with a lightweight camera overlay.
const dot = (a, b) => a.reduce((v, n, i) => v + n * b[i], 0);
const sub = (a, b) => a.map((n, i) => n - b[i]);
const add = (a, b) => a.map((n, i) => n + b[i]);
const scale = (a, s) => a.map(n => n * s);
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const unit = a => scale(a, 1 / Math.hypot(...a));
const mix = (a,b,u) => a.map((n,i)=>n+(b[i]-n)*u);
const ease = x => { const u=Math.max(0,Math.min(1,x));return u*u*(3-2*u); };
const NS = 'http://www.w3.org/2000/svg';
function element(tag, attrs, parent) {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  parent?.append(node); return node;
}

export async function createScene(container, asset, caption) {
  const response = await fetch(asset('cameras.json'));
  if (!response.ok) throw Error('Camera data unavailable');
  const data = await response.json();
  const canvas = container.querySelector('canvas'), svg = container.querySelector('svg');
  const floor = element('path', { class: 'map-floor' }, svg);
  const ring = element('path', { class: 'map-ring' }, svg);
  const sourceTrail = element('path', { class: 'map-source-trail', 'aria-label': 'Source video camera trajectory' }, svg);
  const movingTrail = element('path', { class: 'map-moving-trail', 'aria-label': 'View 11 moving camera trajectory' }, svg);
  const derivation = element('path', { class: 'map-derivation' }, svg);
  const markers = data.views.filter(v => v.id !== 11).map(v => {
    const group = element('g', { class: 'map-camera map-fixed', role: 'img', 'aria-label': `View ${v.id} camera` }, svg);
    const foot = element('path', { class: 'map-foot' }, group);
    const rig = element('path', { class: 'map-rig' }, group);
    const dot = element('circle', { r: 2, class: 'map-dot' }, group);
    const badge = element('g', { class: 'map-badge' }, group);
    element('rect', { x: -10, y: -8, width: 20, height: 16, rx: 5, class: 'map-badge-bg' }, badge);
    const label = element('text', { class: 'map-number', 'dominant-baseline': 'central' }, badge);
    label.textContent = String(v.id).padStart(2, '0');
    return { ...v, group, rig, foot, dot, badge };
  });
  function cameraMarker(kind, label) {
    const group = element('g', { class: `map-camera map-${kind}`, 'data-camera': kind, role: 'img', 'aria-label': label + ' camera' }, svg);
    const rig = element('path', { class: `map-${kind}-frustum` }, group);
    const cursor = element('circle', { r: kind === 'source' ? 3.2 : 2.6, class: `map-${kind}-cursor` }, group);
    const leader = element('path', { class: `map-${kind}-leader` }, group);
    const badge = element('g', { class: 'map-badge' }, group);
    const badgeWidth = kind === 'source' ? 48 : 70;
    element('rect', { width: badgeWidth, height: 20, rx: 6, class: 'map-badge-bg' }, badge);
    const text = element('text', { x: badgeWidth / 2, y: 10, class: `map-${kind}-label`, 'dominant-baseline': 'central' }, badge);
    text.textContent = label;
    return {group, rig, cursor, leader, badge, badgeWidth};
  }
  const sourceCamera = cameraMarker('source', 'Source');
  const movingCamera = cameraMarker('moving', '11 · Moving');
  let width = 400, height = 250, selected = 11, time = 0, drawCloud, introTime = 0;
  let labelObstacles = [], labelLayout = '';
  let eye, right, up, forward;
  let focal = 1 / Math.tan(43 * Math.PI / 360);
  function camera() {
    const compact=width/height<1.1;
    eye = compact ? [-1.75,-1.25,-2.2] : [-1.43,-.79,-1.08];
    let target=[-.02,-.07,.72], fov=43;
    if(introTime!==null){
      const orbit=ease((introTime-2.1)/5.9);
      const destination=compact?[-1.65-orbit*.1,-1.25,-2.2]:[-1.32-orbit*.11,-.75-orbit*.04,-1.15+orbit*.07];
      const pull=ease((introTime-.7)/2.5);
      eye=mix(data.source.slice(0,3),destination,pull);
      const aim=unit(mix(data.source.slice(3,6),unit(sub(target,destination)),pull));
      target=add(eye,aim);fov=27.61+(43-27.61)*pull;
    }
    focal=1/Math.tan(fov*Math.PI/360);
    forward = unit(sub(target, eye));
    right = unit(cross(forward, [0, -1, 0]));
    up = cross(right, forward);
  }
  function project(point) {
    const d = sub(point, eye), z = Math.max(.02, dot(d, forward));
    return [(dot(d, right) * focal / z * height + width) / 2,
      (height - dot(d, up) * focal / z * height) / 2];
  }
  function path(points) { return points.map((p, i) => `${i ? 'L' : 'M'}${project(p).map(n => n.toFixed(1)).join(',')}`).join(' '); }
  function place(node, p) {
    const [x, y] = project(p);
    node.setAttribute('cx', x);
    node.setAttribute('cy', y);
  }
  function poseAt(poses, fps, t) {
    const k = Math.max(0, Math.min(poses.length - 1, t * fps));
    const a = poses[Math.floor(k)], b = poses[Math.min(Math.floor(k)+1, poses.length-1)];
    return a.map((v, i) => v + (b[i] - v) * (k % 1));
  }
  function frustumPath(pose,size=.075,maxPixels=18){
    const p=pose.slice(0,3),direction=unit(pose.slice(3,6)),x=unit(pose.slice(6,9)),y=unit(cross(direction,x));
    const cornersAt = length => {
      const end=add(p,scale(direction,length));
      return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([a,b])=>add(add(end,scale(x,a*length*.4)),scale(y,b*length*.23)));
    };
    let corners=cornersAt(size);
    // Keep nearby cameras small during the pullback, including on narrow screens.
    const origin=project(p),extent=Math.max(...corners.map(c=>Math.hypot(...sub(project(c),origin))));
    const limit=width<600?maxPixels*.8:maxPixels;
    if(extent>limit)corners=cornersAt(size*limit/extent);
    return path([...corners,corners[0]])+corners.map(c=>path([p,c])).join('');
  }
  function placeCamera(marker, pose, kind) {
    const p=pose.slice(0,3),[x,y]=project(p),isSource=kind==='source';
    marker.rig.setAttribute('d',frustumPath(pose,isSource?.065:.085,isSource?18:20));
    place(marker.cursor,p);
    const occupied=[...labelObstacles,...markers.map(v=>v.badgeBounds).filter(Boolean)];
    if(!isSource&&sourceCamera.badgeBounds)occupied.push(sourceCamera.badgeBounds);
    const overlap=box=>occupied.reduce((area,b)=>area+
      Math.max(0,Math.min(box.x+box.width+4,b.x+b.width)-Math.max(box.x-4,b.x))*
      Math.max(0,Math.min(box.y+box.height+4,b.y+b.height)-Math.max(box.y-4,b.y)),0);
    const offsets=isSource?[12,-30,36,-54,-78]:[-24,-48,12,36,-78];
    let best,leastOverlap=Infinity;
    // Keep labels separate when the source and reshot cameras share a position.
    for(const dy of offsets){
      for(const left of [isSource,!isSource]){
        const box={x:Math.max(8,Math.min(width-marker.badgeWidth-8,x+(left?-12-marker.badgeWidth:12))),
          y:Math.max(8,Math.min(height-28,y+dy)),width:marker.badgeWidth,height:20};
        const area=overlap(box);
        if(area<leastOverlap){best=box;leastOverlap=area;}
        if(!area)break;
      }
      if(!leastOverlap)break;
    }
    marker.badgeBounds=best;
    marker.badge.setAttribute('transform',`translate(${best.x},${best.y})`);
    const endX=best.x>x?best.x:best.x+best.width,endY=best.y+10;
    marker.leader.setAttribute('d',`M${x},${y} L${(x+endX)/2},${endY} L${endX},${endY}`);
  }
  function update(id = selected, t = time) {
    selected = id; time = t;
    const sourcePose=poseAt(data.sourceMotion,data.sourceFps,t);
    const movingPose=poseAt(data.views.find(v=>v.id===11).motion,data.motionFps,t);
    // Source and Moving always retain their own pose and label, including when
    // a fixed reshot is selected. Their starting positions intentionally coincide.
    placeCamera(sourceCamera,sourcePose,'source');placeCamera(movingCamera,movingPose,'moving');
    const pose = id === 11 ? movingPose : data.views.find(v => v.id === id).pose;
    const position = pose.slice(0, 3);
    const from = project(sourcePose.slice(0, 3)), to = project(position);
    derivation.setAttribute('d', `M${from} Q${(from[0]+to[0])/2},${Math.min(from[1],to[1])-22} ${to}`);
    markers.forEach(v => {
      v.group.classList.toggle('selected', v.id === id);
    });
    const opacity=introTime===null?1:ease((introTime-3.6)/.5);
    sourceTrail.style.opacity=String(opacity*.65);movingTrail.style.opacity=String(opacity*(id===11?.7:.4));
  }
  function render() {
    camera();
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    const layoutKey=`${width}:${height}:${introTime===null}`;
    if(layoutKey!==labelLayout){
      labelLayout=layoutKey;
      // Cache the card bounds so moving labels never require per-frame DOM layout.
      const selector=introTime===null?'.view-tile, .source-card, .overview-heading':'.source-card, .scene-heading';
      labelObstacles=[...container.parentElement.querySelectorAll(selector)].map(node=>({
        x:node.offsetLeft-container.offsetLeft,y:node.offsetTop-container.offsetTop,
        width:node.offsetWidth,height:node.offsetHeight
      }));
    }
    const grid = [];
    for (let x = -.8; x <= .8; x += .2) grid.push(path([[x,.135,-.4],[x,.135,2.2]]));
    for (let z = -.4; z <= 2.21; z += .2) grid.push(path([[-.8,.135,z],[.8,.135,z]]));
    floor.setAttribute('d', grid.join(''));
    ring.setAttribute('d',path(Array.from({length:81},(_,i)=>[Math.cos(i/80*Math.PI*2)*.77,.13,Math.sin(i/80*Math.PI*2)*.77+.73])));
    const route=data.views.find(v => v.id === 11).motion;
    const progress=introTime===null?1:ease((introTime-3.8)/3.8);
    movingTrail.setAttribute('d',path(route.slice(0,Math.max(2,Math.ceil(route.length*progress))).map(p=>p.slice(0,3))));
    sourceTrail.setAttribute('d',path(data.sourceMotion.slice(0,Math.max(2,Math.ceil(data.sourceMotion.length*progress))).map(p=>p.slice(0,3))));
    markers.forEach(v => {
      const p=v.pose.slice(0,3),opacity=introTime===null?1:ease((introTime-3.1-(v.id-1)*.22)/.5);
      const [x,y]=project(p);
      v.badgeBounds={x:x-10,y:y-23,width:20,height:16};
      place(v.dot,p);v.badge.setAttribute('transform',`translate(${x},${y-15})`);
      v.rig.setAttribute('d',frustumPath(v.pose));v.foot.setAttribute('d',path([p,[p[0],.13,p[2]]]));
      v.group.style.opacity=opacity;
    });
    const reveal=introTime===null?1:ease((introTime-2.7)/.8);
    for(const node of [floor,ring,sourceCamera.group,movingCamera.group,sourceTrail,movingTrail,derivation])node.style.visibility=reveal>.01?'visible':'hidden';
    update(introTime===null?selected:11,introTime===null?time:progress*data.duration);drawCloud?.();
  }
  function layout(){
    const rect=canvas.getBoundingClientRect();if(rect.width<1||rect.height<1)return;
    width=rect.width;height=rect.height;render();
  }
  new ResizeObserver(layout).observe(canvas);
  layout();

  async function geometry() {
    let gl;
    try { gl = canvas.getContext('webgl', { alpha: true, antialias: false, powerPreference: 'low-power' }); } catch { /* SVG map still works. */ }
    if (!gl) { caption('Camera positions · 3D preview unavailable'); return; }
    canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault(); drawCloud = null; caption('Camera positions · 3D preview unavailable');
    });
    const compressed = 'DecompressionStream' in window;
    const result = await fetch(asset(compressed ? 'scene.bin.gz' : 'scene.bin'));
    if (!result.ok) throw Error('Scene unavailable');
    // Some static hosts mark .gz as Content-Encoding: gzip, which fetch already decodes.
    // Inspect the actual payload so raw files and either hosting convention work alike.
    const payload=await result.arrayBuffer(),signature=new Uint8Array(payload,0,Math.min(2,payload.byteLength));
    const bytes=signature[0]===31&&signature[1]===139
      ? await new Response(new Blob([payload]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
      : payload;
    const header = new DataView(bytes), count = header.getUint32(4, true);
    if (header.getUint32(0, true) !== 0x3241534f || bytes.byteLength !== 32 + count * 9) throw Error('Invalid scene');
    const lower = [0,1,2].map(i => header.getFloat32(8+i*4,true));
    const span = [0,1,2].map(i => header.getFloat32(20+i*4,true));
    const packed = new Uint8Array(bytes, 32), positions = new Uint16Array(count*3), colors = new Uint8Array(count*3);
    for (let axis = 0; axis < 3; axis++) {
      let value = 0;
      for (let i = 0; i < count; i++) {
        value = (value + packed[axis*count*2+i] + (packed[(axis*2+1)*count+i]<<8)) & 65535;
        positions[i*3+axis] = value; colors[i*3+axis] = packed[count*(6+axis)+i];
      }
    }
    function shader(type, code) {
      const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error('Shader unavailable');
      return s;
    }
    const program = gl.createProgram();
    const vs = shader(gl.VERTEX_SHADER, `
      attribute vec3 aPosition, aColor;
      uniform vec3 uLower,uSpan,uEye,uRight,uUp,uForward;
      uniform float uFocal,uAspect,uSize;
      varying vec3 color; varying float depth;
      void main(){vec3 p=aPosition*uSpan+uLower-uEye; float z=dot(p,uForward);
        gl_Position=vec4(dot(p,uRight)*uFocal/uAspect,dot(p,uUp)*uFocal,1.002*z-.02,z);
        gl_PointSize=clamp(uSize/max(.2,z),1.0,12.0);color=pow(aColor,vec3(.72));depth=aPosition.z;}`);
    const fs = shader(gl.FRAGMENT_SHADER, `precision mediump float; varying vec3 color;varying float depth;uniform float uReveal;
      void main(){float d=length(gl_PointCoord-.5)*2.;if(d>1.||depth>uReveal)discard;
        float edge=1.-smoothstep(0.,.065,abs(depth-uReveal));float alpha=smoothstep(1.,.15,d);
        gl_FragColor=vec4(color+vec3(.12,.23,.10)*edge,alpha*.96);}`);
    gl.attachShader(program, vs); gl.attachShader(program, fs); gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error('Renderer unavailable');
    gl.deleteShader(vs); gl.deleteShader(fs); gl.useProgram(program);
    for (const [name, values, type] of [['aPosition',positions,gl.UNSIGNED_SHORT],['aColor',colors,gl.UNSIGNED_BYTE]]) {
      gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,values,gl.STATIC_DRAW);
      const location=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(location);gl.vertexAttribPointer(location,3,type,true,0,0);
    }
    const uniforms = Object.fromEntries(['Lower','Span','Eye','Right','Up','Forward','Focal','Aspect','Size','Reveal'].map(n => [n,gl.getUniformLocation(program,'u'+n)]));
    gl.uniform3fv(uniforms.Lower,lower);gl.uniform3fv(uniforms.Span,span);gl.uniform1f(uniforms.Focal,focal);
    gl.enable(gl.DEPTH_TEST);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    drawCloud = () => {
      const dpr = Math.min(devicePixelRatio || 1, 1.5);
      if(canvas.width!==Math.round(width*dpr)||canvas.height!==Math.round(height*dpr)){canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);}
      gl.viewport(0,0,canvas.width,canvas.height);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      for(const [name,value] of [['Eye',eye],['Right',right],['Up',up],['Forward',forward]]) gl.uniform3fv(uniforms[name],value);
      gl.uniform1f(uniforms.Focal,focal);gl.uniform1f(uniforms.Aspect,width/height);gl.uniform1f(uniforms.Size,6.3*dpr);
      gl.uniform1f(uniforms.Reveal,introTime===null?2:Math.max(0,(introTime-.1)/2.5));
      gl.drawArrays(gl.POINTS,0,count);
    };
    drawCloud();container.dataset.geometry='ready';caption('Reconstructed from source');
  }
  const ready=geometry().catch(() => caption('Camera positions · 3D preview unavailable'));
  return {ready,hasGeometry:()=>!!drawCloud,update,
    setIntroTime(t){introTime=t;render();},
    overview(){introTime=null;render();}
  };
}
