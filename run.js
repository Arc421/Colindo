async page => {
 const out=[]; const errs=[]; page.on('console',m=>{if(m.type()=='error')errs.push(m.text())}); page.on('pageerror',e=>errs.push(''+e)); page.on('response',r=>{if(r.status()>=400)errs.push(r.status()+' '+r.url())});
 for (const [n,w,h] of [['d',1366,768],['m',375,720]]) for (const [p,u] of [['home',''],['guide','guide/']]) {
  await page.setViewportSize({width:w,height:h}); await page.goto('http://127.0.0.1:8711/'+u); await page.waitForTimeout(2500);
  await page.screenshot({path:`${n}-${p}.png`});
  if(p=='guide') await page.screenshot({path:`${n}-${p}-full.png`,fullPage:true});
  out.push([n,p,await page.evaluate(()=>[document.documentElement.scrollWidth,innerWidth,document.documentElement.scrollHeight])]);
  if(p=='home'){ await page.getByText(/Watch/).first().click(); await page.waitForTimeout(3000); await page.screenshot({path:`${n}-film.png`});
   out.push(await page.evaluate(()=>[...document.querySelectorAll('video')].map(v=>[v.currentSrc,v.paused,v.muted,v.currentTime,v.controls,v.textTracks.length]))); await page.keyboard.press('Escape'); await page.waitForTimeout(500);
   out.push(await page.evaluate(()=>[...document.querySelectorAll('dialog')].map(d=>d.open)));
   for(let i=1;i<9;i++){await page.evaluate(i=>window.scrollTo(0,(document.documentElement.scrollHeight-innerHeight)*i/8),i);await page.waitForTimeout(900);await page.screenshot({path:`${n}-s${i}.png`});}
  }}
 return JSON.stringify({out,errs},null,1)}
