/* Runtime DOM contract regression checks without external dependencies.
 * Run: node --test tests/test_serat_background.cjs
 */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const sdk=fs.readFileSync(require('node:path').join(__dirname,'../worker/src/sdk.js'),'utf8');
function setup(master,photo,enabled=false,hasSlot=false,hasInterlude=false) {
  const nodes=[];
  const ready={};
  const make=()=> {
    const attrs=new Map(), classes=new Set();
    return {children:[], classList:{add:c=>classes.add(c),remove:c=>classes.delete(c),contains:c=>classes.has(c)},
      appendChild(n){this.children.push(n);}, get firstElementChild(){return this.children[0]},
      setAttribute(k,v){attrs.set(k,v);},getAttribute(k){return attrs.get(k)||null},removeAttribute(k){attrs.delete(k)},
      remove(){const i=nodes.indexOf(this);if(i>=0)nodes.splice(i,1);},
      before(n){nodes.push(n);}};
  };
  const main=make();const head=make();const slot=make();const interlude=make();
  let interludeRemoved=false; interlude.remove=()=>{interludeRemoved=true};
  const doc={
    documentElement: make(),head, querySelector:s=>s==='main#main'?main:null,
    querySelectorAll:s=>s==="img[data-ryne-background-photo]" && hasSlot?[slot]:s==='figure.interlude[data-ryne-slot="interlude-art"]' && hasInterlude && !interludeRemoved?[interlude]:[],getElementById:id=>head.children.find(x=>x.id===id),
    createElement:make,addEventListener:(k,cb)=>ready[k]=cb
  };
  let port;
  class Channel { constructor(){this.port1={};this.port2={};port=this.port1;} }
  const window={__RYNE__:{master,background_photo:enabled,data:{background:{photo}}},location:{search:'?bridge=test'},parent:{postMessage(){}}};
  vm.runInNewContext(sdk,{window,document:doc,navigator:{},URLSearchParams,MessageChannel:Channel,console,setTimeout});
  ready.DOMContentLoaded();
  return {nodes,main,slot,get interludeRemoved(){return interludeRemoved;},set(photo){port.onmessage({data:{ns:'ryne',v:1,type:'data',data:{background:{photo}}}})}};
}
const preview='/api/pub/media/id/photo.webp?pt=inv:id.123.abcd';
test('plain mode has no background and leaves original layout',()=>{
 const f=setup('serat','');assert.equal(f.nodes.length,0);assert.equal(f.main.classList.contains('ryne-serat-glass'),false);
});
test('signed media works, replacing/reverting never stacks layers',()=>{
 const f=setup('serat',preview);assert.equal(f.nodes.length,1);
 assert.equal(f.nodes[0].firstElementChild.getAttribute('src'),preview);
 assert.equal(f.nodes[0].getAttribute('aria-hidden'),'true');
 f.set('/api/pub/media/id/next.webp'); assert.equal(f.nodes.length,1);
 assert.equal(f.nodes[0].firstElementChild.getAttribute('src'),'/api/pub/media/id/next.webp');
 f.set('');assert.equal(f.nodes.length,0);assert.equal(f.main.classList.contains('ryne-serat-glass'),false);
 f.set(preview);assert.equal(f.nodes.length,1);
});
test('unopted masters and external URLs are ignored',()=>{
 assert.equal(setup('other',preview).nodes.length,0);
 assert.equal(setup('serat','https://example.test/photo.webp').nodes.length,0);
});

test('opt-in master uses its own slot and clearing restores default',()=>{
 const f=setup('future',preview,true,true);
 assert.equal(f.nodes.length,0);
 assert.equal(f.slot.getAttribute('src'),preview);
 assert.equal(f.slot.hidden,false);
 f.set('');assert.equal(f.slot.getAttribute('src'),null);assert.equal(f.slot.hidden,true);
 f.set('/api/pub/media/id/new.webp');assert.equal(f.slot.hidden,false);
 const other=setup('other',preview,false,true);assert.equal(other.slot.getAttribute('src'),null);
});

test('only Serat removes legacy stock photo interlude',()=>{
 assert.equal(setup('serat','',false,false,true).interludeRemoved,true);
 assert.equal(setup('serat',preview,false,false,true).interludeRemoved,true);
 assert.equal(setup('other',preview,true,true,true).interludeRemoved,false);
});
