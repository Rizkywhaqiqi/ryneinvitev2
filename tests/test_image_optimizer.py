"""Real Chromium tests of the exact compiled customer-photo optimizer."""
import base64
import pathlib
import sys
from playwright.sync_api import sync_playwright

source = pathlib.Path(sys.argv[1]).read_bytes()
module_url = "data:text/javascript;base64," + base64.b64encode(source).decode()
with sync_playwright() as p:
    import os
    browser = p.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH") or None, args=["--no-sandbox"])
    page = browser.new_page()
    result = page.evaluate("""async moduleUrl => {
      const { optimizeImage, MAX_PHOTO_BYTES } = await import(moduleUrl);
      const c = document.createElement("canvas");
      c.width = 2400; c.height = 1600;
      const ctx = c.getContext("2d");
      const pixels = ctx.createImageData(c.width,c.height);
      let state=42;
      for(let i=0;i<pixels.data.length;i+=4){
        state=(Math.imul(state,1664525)+1013904223)>>>0;
        pixels.data[i]=state>>>24;
        pixels.data[i+1]=state>>>16;
        pixels.data[i+2]=state>>>8;
        pixels.data[i+3]=255;
      }
      ctx.putImageData(pixels,0,0);
      ctx.clearRect(0,0,400,400);
      const original=await new Promise(r=>c.toBlob(r,"image/png"));
      const file=new File([original],"fixture.png",{type:"image/png"});
      const optimized=await optimizeImage(file);
      const bmp=await createImageBitmap(optimized);
      const out=document.createElement("canvas");
      out.width=bmp.width;out.height=bmp.height;
      const outCtx=out.getContext("2d");
      outCtx.drawImage(bmp,0,0);
      const alpha=outCtx.getImageData(10,10,1,1).data[3];
      const checks=[
        optimized.type==="image/webp",
        optimized.size<=MAX_PHOTO_BYTES,
        Math.max(bmp.width,bmp.height)<=1600,
        alpha===0,
        optimized.size<original.size,
      ];
      for(const bad of [new File(["<svg/>"],"x.svg",{type:"image/svg+xml"}),new File(["not a png"],"x.png",{type:"image/png"})]){
        try{await optimizeImage(bad);checks.push(false)}catch{checks.push(true)}
      }
      bmp.close();
      // Emulate a phone without ImageBitmap and without a native WebP encoder.
      const native=HTMLCanvasElement.prototype.toBlob;
      window.createImageBitmap=undefined;
      const small=document.createElement("canvas");
      small.width=120; small.height=80;
      const camera=new File([await new Promise(r=>small.toBlob(r,"image/jpeg"))],"camera.jpg");
      HTMLCanvasElement.prototype.toBlob=function(cb){native.call(this,cb,"image/png")};
      let calls=0;
      const mobile=await optimizeImage(camera,async (pixels,quality)=>{
        calls++;
        checks.push(pixels.width===120 && pixels.height===80);
        small.getContext("2d").putImageData(pixels,0,0);
        return (await new Promise(r=>native.call(small,r,"image/webp",quality))).arrayBuffer();
      });
      checks.push(calls===1, mobile.type==="image/webp", (await mobile.slice(8,12).text())==="WEBP");
      try {await optimizeImage(camera,()=>original.arrayBuffer());checks.push(false)}catch{checks.push(true)}
      HTMLCanvasElement.prototype.toBlob=native;
      return {checks,original:original.size,optimized:optimized.size,dimensions:[out.width,out.height],alpha};
    }""", module_url)
    browser.close()
    assert all(result["checks"]), result
    print("PASS: WebP, 1 MiB cap, resize, transparent alpha, size savings, SVG and corrupt data rejection:", result)
