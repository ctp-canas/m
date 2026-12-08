import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {chromium} from 'playwright';

const server=await createServer({server:{host:'127.0.0.1',port:0}});
let browser;
try{
  await server.listen();
  browser=await chromium.launch();
  const cases=[[1280,550],[1366,600],[1024,600],[800,500],[640,480],[390,660],[320,568],[768,380]];
  for(const [width,height] of cases){
    const page=await browser.newPage({viewport:{width,height}});
    // The fixture must never contact a production backend.
    await page.route('https://**/*',route=>route.abort());
    await page.goto(new URL('qa/student-editor.html',server.resolvedUrls.local[0]).href);
    await page.getByRole('dialog',{name:'Editar expediente'}).waitFor();
    for(let step=0;step<6;step++){
      await page.locator('.wizard-steps button').nth(step).click();
      // Also check at the end of long sections, after scrolling the data area.
      for(const bottom of [false,true]){
        await page.locator('.editor-body').evaluate((body,bottom)=>{body.scrollTop=bottom?body.scrollHeight:0},bottom);
        const bounds=await page.locator('.modal').boundingBox();
        for(const button of await page.locator('.modal-footer button').all()){
          const box=await button.boundingBox();
          assert(box&&bounds);
          const label=await button.innerText();
          assert(box.y>=bounds.y&&box.y+box.height<=bounds.y+bounds.height+1&&box.y+box.height<=height,`${width}×${height}, paso ${step+1}: ${label} quedó fuera de la ventana`);
          assert(box.x>=0&&box.x+box.width<=width,`${label} quedó fuera del ancho disponible`);
          if(await button.isEnabled())await button.click({trial:true,timeout:3000});
        }
      }
    }
    await page.locator('.wizard-steps button').first().click();
    await page.getByRole('button',{name:'Guardar expediente',exact:true}).click();
    assert.equal(await page.locator('body').getAttribute('data-saved'),'true','El botón visible debe ejecutar el guardado de prueba');
    console.log(`Correcto: ${width}×${height}, seis pasos y guardado ficticio accesibles.`);
    await page.close();
  }
}finally{await browser?.close();await server.close()}
