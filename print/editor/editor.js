"use strict";
const el = id => document.getElementById(id);
const edges = ["left", "right", "top", "bottom"];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const round = n => Math.round(n * 1000) / 1000;
let design, template, presets, side = "front", selected = null;
let revision = 0, timer, drag;
const layers = () => design[side];
const object = () => layers().find(o => o.id === selected);
const displayUnits = () => template.unitsPerDisplayUnit ?? template.unitsPerInch;
const title = o => o.type === "image" ? (o.name || "Image") : (o.text || "Empty text");
const transform = o => `translate(${o.x} ${o.y}) rotate(${o.tilt})`;
const visibleRatio = o => o.pixelWidth * (100-o.crop.left-o.crop.right) /
    (o.pixelHeight * (100-o.crop.top-o.crop.bottom));
const message = text => { el("status").textContent = text; };

async function post(path, settings) {
  const body = JSON.stringify(settings);
  if (new Blob([body]).size > 32*1024*1024) throw Error("This design exceeds 32 MB. Use smaller images.");
  const r = await fetch(path, {method:"POST", headers:{"Content-Type":"application/json"}, body});
  if (!r.ok) throw Error(await r.text());
  return r;
}
function download(blob, name) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob); link.download = name; link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
function selectionList() {
  const select = el("objects");
  select.replaceChildren(new Option("Select…", ""), new Option("Card background", "card"));
  for (const face of ["front","back"]) {
    const group = document.createElement("optgroup"); group.label = face === "front" ? "Front" : "Back";
    for (const o of [...design[face]].reverse()) group.append(new Option(title(o), o.id));
    select.append(group);
  }
  select.value = selected || "";
}
function showPose() {
  const o = object();
  if (!o) return;
  el("x").value = round(o.x / displayUnits()); el("y").value = round(o.y / displayUnits());
  el("tilt").value = o.tilt;
}
function showStops() {
  const list = el("stops"); list.replaceChildren();
  const stops = design.gradient.stops;
  stops.forEach((stop, i) => {
    const row = document.createElement("div"); row.className = "stop";
    const ink = document.createElement("input"); ink.type = "color"; ink.value = stop.color;
    ink.setAttribute("aria-label", `Stop ${i+1} color`);
    ink.oninput = () => { stop.color = ink.value; refresh(); };
    const pos = document.createElement("input"); pos.type = "number"; pos.min=0; pos.max=100; pos.step=.1;
    pos.value = stop.at; pos.setAttribute("aria-label", `Stop ${i+1} position (%)`);
    pos.onchange = () => {
      if (Number.isFinite(pos.valueAsNumber)) stop.at = clamp(pos.valueAsNumber, 0, 100);
      pos.value = stop.at; refresh();
    };
    const remove = document.createElement("button"); remove.textContent = "Remove"; remove.disabled = stops.length <= 2;
    remove.onclick = () => { stops.splice(i, 1); showStops(); refresh(); };
    row.append(ink, pos, remove); list.append(row);
  });
}
function inspector() {
  selectionList();
  const o = object(), card = selected === "card";
  el("side").value = side;
  el("heading").textContent = card ? "Card background" : o ? (o.type === "image" ? "Image" : "Text") : "Inspector";
  el("empty").hidden = card || !!o; el("cardTools").hidden = !card;
  el("textTools").hidden = o?.type !== "text"; el("imageTools").hidden = o?.type !== "image";
  el("transformTools").hidden = !o;
  if (card) {
    el("fill").value = design.gradient ? "gradient" : "solid";
    el("paper").value = design.paper;
    el("solidTools").hidden = !!design.gradient; el("gradientTools").hidden = !design.gradient;
    if (design.gradient) { el("angle").value = design.gradient.angle; showStops(); }
  }
  if (o) {
    showPose();
    el("raise").disabled = o === layers().at(-1); el("lower").disabled = o === layers()[0];
    if (o.type === "text") {
      const circular = o.style === "circular", wordart = !circular && o.style !== "plain";
      el("text").value = o.text; el("kind").value = wordart ? "wordart" : o.style;
      el("inkTools").hidden = wordart; el("ink").value = o.ink;
      el("circleTools").hidden = !circular;
      if (circular) {
        el("radius").value = round(o.radius / displayUnits());
        el("arc").value = o.arc;
        el("circleDirection").value = o.direction;
      }
      el("preset").hidden = !wordart;
      el("preset").textContent = presets.find(p => p.key === o.style)?.label || "Choose WordArt";
      el("size").value = round(o.size * 72 / template.unitsPerInch);
    } else {
      el("width").value = round(o.width / displayUnits());
      el("height").value = round(o.width / visibleRatio(o) / displayUnits());
      for (const edge of edges) el("crop-"+edge).value = o.crop[edge];
    }
  }
  for (const node of el("proof").querySelectorAll("[data-layer]"))
    node.classList.toggle("active", node.dataset.layer === selected);
}
function orientProof() {
  el("proof").dataset.side = side;
  const faces = side === "back" ? "Front above fold · Back below" : "Back above fold · Front below";
  const unit = template.unit === "cm" ? " cm" : "″";
  el("dimensions").textContent = `${round(template.width/displayUnits())}${unit} × ${round(2*template.faceHeight/displayUnits())}${unit} · ${faces}`;
}
function select(id, face=side) {
  selected = id; side = face;
  if (!drag) orientProof();
  inspector();
}
function drawProof(markup) {
  const svg = new DOMParser().parseFromString(markup, "image/svg+xml").documentElement;
  if (svg.localName !== "svg") throw Error("Could not read the card preview.");
  el("proof").replaceChildren(document.importNode(svg, true));
  for (const node of el("proof").querySelectorAll("[data-layer]")) {
    const o = design[node.closest("#front, #back").id].find(item => item.id === node.dataset.layer);
    if (!o) continue;
    node.setAttribute("transform", transform(o));
    const box = o.type === "image" ? {x:-o.width/2, y:-o.width/visibleRatio(o)/2,
      width:o.width, height:o.width/visibleRatio(o)} : node.getBBox();
    const hit = document.createElementNS("http://www.w3.org/2000/svg","rect");
    for (const key of ["x","y","width","height"]) hit.setAttribute(key,box[key] || 0);
    hit.setAttribute("class","hit"); node.append(hit);
    node.classList.toggle("active", o.id === selected);
  }
}
function refresh(delay=75) {
  const current = ++revision; clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      const markup = await (await post("/preview",design)).text();
      if (current === revision && !drag) { drawProof(markup); message(""); }
    } catch (e) { if (current === revision) message(e.message); }
  },delay);
}
async function load(settings) {
  const markup = await (await post("/preview",settings)).text();
  ++revision; clearTimeout(timer); drag = null;
  design = settings; select(null, "front"); drawProof(markup); message("");
}
function localPoint(event, face) {
  const matrix = el("proof").querySelector("#"+face).getScreenCTM();
  return new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix.inverse());
}
function faceAt(event) {
  return localPoint(event, "front").y < 0 ? "back" : "front";
}
function move(o, x, y) {
  o.x = round(clamp(x,0,template.width)); o.y = round(clamp(y,0,template.faceHeight));
  const node = el("proof").querySelector(`[data-layer="${CSS.escape(o.id)}"]`);
  if (node) node.setAttribute("transform",transform(o));
  showPose();
}
const proof = el("proof");
proof.onpointerdown = event => {
  if (event.button !== 0 || !design || !proof.firstElementChild) return;
  const target = event.target.closest("[data-layer]");
  const face = target ? target.closest("#front, #back").id : faceAt(event);
  const o = target && design[face].find(item => item.id === target.dataset.layer);
  if (!o) { select("card",face); return; }
  const pt = localPoint(event,face);
  drag = {o, face, dx:o.x-pt.x, dy:o.y-pt.y, pointer:event.pointerId};
  // Keep the grabbed point under the pointer. Turn to the selected face on release.
  select(o.id,face);
  proof.setPointerCapture(event.pointerId); proof.classList.add("dragging"); event.preventDefault();
};
proof.onpointermove = event => {
  if (event.pointerId !== drag?.pointer) return;
  const pt = localPoint(event,drag.face);
  move(drag.o,pt.x+drag.dx,pt.y+drag.dy);
};
function endDrag(event) {
  if (event.pointerId !== drag?.pointer) return;
  drag=null; proof.classList.remove("dragging"); orientProof(); refresh(0);
}
proof.onpointerup = proof.onpointercancel = proof.onlostpointercapture = endDrag;

function addLayer(props, face=side, point={x:template.width/2,y:template.faceHeight/2}) {
  const o = {id:crypto.randomUUID(),x:round(clamp(point.x,0,template.width)),
    y:round(clamp(point.y,0,template.faceHeight)),tilt:0,...props};
  design[face].push(o); select(o.id, face); refresh(0);
}
function zeroCrop() { return {left:0,right:0,top:0,bottom:0}; }
async function readSvg(file) {
  const blob = file.slice(0, file.size, "image/svg+xml");
  const src = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  const image = new Image();
  image.src = src;
  try { await image.decode(); }
  catch { throw Error("Could not read this SVG. Check that it opens as an image."); }
  // A viewBox-only SVG has an aspect ratio but no intrinsic pixel dimensions.
  const root = new DOMParser().parseFromString(await blob.text(), "image/svg+xml").documentElement;
  const box = root.viewBox?.baseVal;
  const useViewBox = box?.width > 0 && box.height > 0 && !root.hasAttribute("width") && !root.hasAttribute("height");
  const pixelWidth = useViewBox ? box.width : image.naturalWidth;
  const pixelHeight = useViewBox ? box.height : image.naturalHeight;
  if (!(pixelWidth > 0 && pixelHeight > 0)) throw Error("The SVG needs a positive size or viewBox.");
  return {src, pixelWidth, pixelHeight};
}
async function readBitmap(file) {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width; canvas.height = bitmap.height;
  canvas.getContext("2d").drawImage(bitmap,0,0); bitmap.close();
  const src = canvas.toDataURL(file.type === "image/jpeg" ? "image/jpeg" : "image/png", .97);
  if (src === "data:,") throw Error("The browser could not decode this image.");
  return {src, pixelWidth:canvas.width, pixelHeight:canvas.height};
}
async function importImage(file, face, point) {
  if (!file) return;
  const original = design;
  const svg = file.type === "image/svg+xml" || /\.svg$/i.test(file.name);
  const image = svg ? await readSvg(file) : await readBitmap(file);
  if (original !== design) return;
  if (image.src.length + new Blob([JSON.stringify(design)]).size > 32*1024*1024-2048)
    throw Error("The image would put the design over 32 MB. Use a smaller image.");
  addLayer({type:"image",name:file.name,...image,
    width:Math.max(1, Math.min(template.width*.55, template.faceHeight*.75*image.pixelWidth/image.pixelHeight)),
    crop:zeroCrop()},face,point);
}
proof.ondragover = e => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); };
proof.ondrop = async e => {
  e.preventDefault();
  const face = faceAt(e);
  try { await importImage(e.dataTransfer.files[0],face,localPoint(e,face)); }
  catch (err) { message(err.message); }
};
function numberControl(id, change) {
  el(id).onchange = () => {
    const input = el(id), value = input.valueAsNumber;
    if (Number.isFinite(value)) change(clamp(value, input.min === "" ? -Infinity : +input.min, input.max === "" ? Infinity : +input.max));
    inspector();
  };
}
function reorder(dir) {
  const list = layers(), index = list.indexOf(object());
  if (index < 0 || index+dir < 0 || index+dir >= list.length) return;
  [list[index], list[index+dir]] = [list[index+dir],list[index]];
  inspector(); refresh(0);
}
async function start() {
  [template,presets] = await Promise.all(["/template","/gallery"].map(async path => (await fetch(path)).json()));
  document.querySelector("h1").textContent = template.name;
  document.title = template.name + " · Print editor";
  for (const label of document.querySelectorAll("[data-unit]")) label.textContent = template.unit || "in";
  el("width").max = 2000/displayUnits();
  el("radius").min = .01;
  el("radius").max = round(Math.max(template.width, template.faceHeight)/displayUnits());
  el("proof").style.aspectRatio = template.width + " / " + 2*template.faceHeight;
  el("x").max = template.width/displayUnits(); el("y").max = template.faceHeight/displayUnits();
  for (const edge of edges) {
    const label = document.createElement("label"); label.textContent = edge[0].toUpperCase()+edge.slice(1);
    const input = document.createElement("input"); input.type="number"; input.min=0; input.max=99; input.step=.1; input.id="crop-"+edge;
    label.append(input); el("crop").append(label);
    numberControl(input.id, value => {
      const opposite = {left:"right", right:"left", top:"bottom", bottom:"top"}[edge];
      object().crop[edge] = Math.min(value,99-object().crop[opposite]); refresh();
    });
  }
  for (const [i, p] of presets.entries()) {
    const tile = document.createElement("button"); tile.value = p.key; tile.title = (i+1)+". "+p.label;
    tile.setAttribute("aria-label",tile.title);
    const img = new Image(); img.src="/samples/"+p.key; img.alt=p.label; tile.append(img);
    tile.onclick = () => { object().style=p.key; el("gallery").close(); inspector(); refresh(); };
    el("tiles").append(tile);
  }
  await load(await (await fetch("/design")).json());
  el("objects").onchange = () => {
    const id = el("objects").value;
    select(id || null, ["front","back"].find(f => design[f].some(o => o.id === id)) || side);
  };
  el("side").onchange = () => select(null,el("side").value);
  el("background").onclick = () => select("card");
  el("addText").onclick = () => {
    addLayer({type:"text",style:"plain",text:"Your text",ink:template.textInk,size:template.textSize});
    el("text").focus(); el("text").select();
  };
  el("addImage").onclick = () => el("imageFile").click();
  el("imageFile").onchange = async () => {
    try { await importImage(el("imageFile").files[0],side); } catch(e) { message(e.message); }
    el("imageFile").value="";
  };
  el("text").oninput = () => { object().text=el("text").value; selectionList(); refresh(240); };
  el("text").onkeydown = event => {
    if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.isComposing) return;
    event.preventDefault();
    const field = event.currentTarget;
    field.setRangeText("\n", field.selectionStart, field.selectionEnd, "end");
    field.dispatchEvent(new Event("input", {bubbles:true}));
  };
  el("kind").onchange = () => {
    const o = object(), kind = el("kind").value;
    o.style = kind === "wordart" ? presets[0].key : kind;
    if (kind === "circular") {
      o.radius ??= round(Math.min(template.width/4, template.faceHeight/4, o.size*2));
      o.arc ??= 360;
      o.direction ??= "clockwise";
    }
    inspector(); refresh();
  };
  numberControl("radius", v => { object().radius = Math.min(v*displayUnits(), Math.max(template.width, template.faceHeight)); refresh(); });
  numberControl("arc", v => { object().arc = v; refresh(); });
  el("circleDirection").onchange = () => { object().direction = el("circleDirection").value; refresh(); };
  el("ink").oninput = () => { object().ink=el("ink").value; refresh(); };
  el("preset").onclick = () => {
    for (const tile of el("tiles").children) tile.setAttribute("aria-pressed",tile.value === object().style);
    el("gallery").showModal();
  };
  el("close").onclick = () => el("gallery").close();
  numberControl("size",v => { object().size=round(v*template.unitsPerInch/72); refresh(); });
  numberControl("x",v => move(object(),v*displayUnits(),object().y));
  numberControl("y",v => move(object(),object().x,v*displayUnits()));
  numberControl("tilt",v => { const o=object(); o.tilt=v; move(o,o.x,o.y); });
  numberControl("width",v => { object().width=round(v*displayUnits()); refresh(); });
  numberControl("height",v => { object().width=clamp(round(v*displayUnits()*visibleRatio(object())),1,2000); refresh(); });
  el("resetCrop").onclick = () => { object().crop=zeroCrop(); inspector(); refresh(); };
  el("raise").onclick=() => reorder(1); el("lower").onclick=() => reorder(-1);
  el("remove").onclick=() => { layers().splice(layers().indexOf(object()),1); select(null); refresh(0); };
  el("paper").oninput=() => { design.paper=el("paper").value; refresh(); };
  el("fill").onchange=() => {
    design.gradient=el("fill").value==="solid" ? null : {angle:0,stops:[{at:0,color:design.paper},{at:100,color:"#808b99"}]};
    inspector(); refresh();
  };
  numberControl("angle",v => { design.gradient.angle=v; refresh(); });
  el("addStop").onclick=() => {
    const stops=design.gradient.stops; const sorted=[...stops].sort((a,b)=>a.at-b.at);
    let gap=0, left=sorted[0], right=sorted[1];
    for (let i=1;i<sorted.length;i++) if (sorted[i].at-sorted[i-1].at>gap) {
      left=sorted[i-1]; right=sorted[i]; gap=right.at-left.at;
    }
    const channels=[1,3,5].map(i=>Math.round((parseInt(left.color.slice(i,i+2),16)+parseInt(right.color.slice(i,i+2),16))/2).toString(16).padStart(2,"0"));
    stops.push({at:(left.at+right.at)/2,color:"#"+channels.join("")}); stops.sort((a,b)=>a.at-b.at);
    showStops(); refresh();
  };
  const filename = template.filename || "header";
  const pdfName = filename + (template.sheet === "actual-size" ? ".pdf" : "-letter.pdf");
  el("save").onclick=()=>download(new Blob([JSON.stringify({ ...design, template: template.id },null,2)],{type:"application/json"}),filename+"-design.json");
  el("open").onclick=()=>el("file").click();
  el("file").onchange=async()=> {
    try { if (el("file").files.length) await load(JSON.parse(await el("file").files[0].text())); }
    catch(e) { message(e.message); } el("file").value="";
  };
  el("pdf").onclick=async()=> {
    el("pdf").disabled=true;
    try { download(await (await post("/sheet.pdf",design)).blob(),pdfName); message(""); }
    catch(e) { message(e.message); } finally { el("pdf").disabled=false; }
  };
}
start().catch(e=>message(e.message));
