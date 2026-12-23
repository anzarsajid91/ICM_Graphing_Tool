// Test-only UI fixture: start/end background worker presentation between
// actual pointer down/up. No engine action is substituted in acceptance;
// the real spill calculation is covered by spill-exclusion-scope-smoke.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
const engine=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8142/';
const browser=await {chromium,firefox}[engine].launch(browserLaunchOptions()),failures=[];
const verify=(name,actual,expected)=>{const pass=Object.is(actual,expected);console.log(JSON.stringify({name,actual,expected,pass}));if(!pass)failures.push(name);};
try{
  const context=await browser.newContext({...browserContextOptions(),viewport:{width:1440,height:900}});
  const page=await context.newPage(),guard=installPrivacyGuard(context,base),errors=[];
  page.on('pageerror',e=>errors.push(e.message));await guard.navigate(page,base);
  await page.evaluate(()=>__ICM_PRECISION_WORKBENCH__.navigate('spills','assessment',true));
  const button=page.locator('#runSpillsBtn');
  await page.evaluate(()=>{
    window.activationFixtureCount=0;
    document.addEventListener('click',event=>{
      if(event.target.closest('#runSpillsBtn')){
        event.preventDefault();event.stopImmediatePropagation();window.activationFixtureCount++;
      }
    },true);
  });
  const position=()=>page.evaluate(()=>{
    const button=document.getElementById('runSpillsBtn'),box=button.getBoundingClientRect(),header=document.querySelector('.topbar');
    return {x:box.x,y:box.y,w:box.width,h:box.height,header:header.getBoundingClientRect().height,scroll:window.scrollY,
      busy:document.body.classList.contains('operation-busy'),hidden:document.getElementById('globalOperation')?.hidden??true,count:window.activationFixtureCount};
  });
  const same=(a,b)=>['x','y','w','h','header','scroll'].every(k=>Math.abs(a[k]-b[k])<.5);
  const records=[];
  for(const width of [1440,1024,900,620,390]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(()=>operationEnd());
    await button.scrollIntoViewIfNeeded();
    const before=await position();
    const {x,y,w,h}=before;
    await page.mouse.move(x+w/2,y+h/2);await page.mouse.down();
    await page.evaluate(()=>operationUpdate('Worker task started',null,'Synthetic long progress copy. The operation begins while the engineer is pressing a control.'));
    const during=await position();
    verify(width+' start preserves action and header geometry during pointer hold',same(before,during),true);
    verify(width+' worker activity state is immediate while visual presentation waits',during.busy&&during.hidden,true);
    await page.mouse.up();
    await page.waitForFunction(()=>!document.getElementById('globalOperation').hidden);
    const after=await position();
    verify(width+' start delivers the original click once',after.count,before.count+1);
    verify(width+' progress visible after release',!after.hidden,true);
    await button.scrollIntoViewIfNeeded();
    const finishing=await position();
    await page.mouse.move(finishing.x+finishing.w/2,finishing.y+finishing.h/2);await page.mouse.down();
    await page.evaluate(()=>operationEnd());
    const held=await position();
    verify(width+' completion preserves action and header geometry during pointer hold',same(finishing,held),true);
    verify(width+' worker idle state is immediate while visual presentation waits',!held.busy&&!held.hidden,true);
    await page.mouse.up();
    await page.waitForFunction(()=>document.getElementById('globalOperation').hidden);
    const complete=await position();
    verify(width+' completion delivers the original click once',complete.count,finishing.count+1);
    verify(width+' completion hides progress after release',complete.hidden,true);
    records.push({width,before,during,after,finishing,held,complete});
  }
  await button.scrollIntoViewIfNeeded();
  const old=await position();
  await page.mouse.move(old.x+old.w/2,old.y+old.h/2);await page.mouse.down();
  await page.evaluate(()=>operationUpdate('Worker task started',null,'Pointer moved away from the action.'));
  await page.mouse.move(5,5);await page.mouse.up();
  await page.waitForFunction(()=>!document.getElementById('globalOperation').hidden);
  verify('release away from action flushes current worker presentation',!(await position()).hidden,true);
  verify('release away from action does not synthesize a click',(await position()).count,old.count);
  await page.evaluate(()=>operationEnd());
  await page.waitForFunction(()=>document.getElementById('globalOperation').hidden);
  await button.focus();await button.press('Enter');
  verify('keyboard activation needs no pointer workaround',(await position()).count,old.count+1);
  const cancellation=await page.evaluate(()=>{
    const el=document.getElementById('runSpillsBtn'),event=type=>new PointerEvent(type,{bubbles:true,pointerId:777,pointerType:'touch',button:0});
    el.dispatchEvent(event('pointerdown'));
    operationUpdate('Superseded task',null,'First pending presentation');
    operationUpdate('Latest task',75,'Current pending presentation');
    const held=document.getElementById('globalOperation').hidden;
    el.dispatchEvent(event('pointercancel'));
    return held;
  });
  verify('synthetic pointer-cancel fixture holds presentation until cancellation',cancellation,true);
  await page.waitForFunction(()=>!document.getElementById('globalOperation').hidden);
  verify('cancel flushes latest coalesced title rather than stale title',await page.locator('#globalOperationTitle').textContent(),'Latest task');
  await page.evaluate(()=>operationEnd());await page.waitForFunction(()=>document.getElementById('globalOperation').hidden);
  const noClick=await page.evaluate(()=>{
    const el=document.getElementById('runSpillsBtn'),r=el.getBoundingClientRect(),
      event=type=>new PointerEvent(type,{bubbles:true,pointerId:778,pointerType:'touch',button:0,clientX:r.x+r.width/2,clientY:r.y+r.height/2});
    el.dispatchEvent(event('pointerdown'));operationUpdate('Suppressed native click',null,'Synthetic no-click escape fixture.');
    el.dispatchEvent(event('pointerup'));return {held:document.getElementById('globalOperation').hidden,count:window.activationFixtureCount};
  });
  verify('touch release reserving native click does not move header prematurely',noClick.held,true);
  await page.waitForFunction(()=>!document.getElementById('globalOperation').hidden,null,{timeout:3000});
  verify('suppressed click escapes without synthetic activation',(await position()).count,noClick.count);
  await page.evaluate(()=>operationEnd());await page.waitForFunction(()=>document.getElementById('globalOperation').hidden);
  const root=process.env.ICM_EVIDENCE_DIR||'./test-results';await fs.mkdir(root,{recursive:true});
  let touchTrace=null;
  if(engine==='chromium'){
    const touchContext=await browser.newContext({...browserContextOptions(),viewport:{width:390,height:844},hasTouch:true,isMobile:true});
    const touchPage=await touchContext.newPage(),touchGuard=installPrivacyGuard(touchContext,base);
    touchPage.on('pageerror',e=>errors.push(e.message));await touchGuard.navigate(touchPage,base);
    await touchPage.evaluate(()=>{
      __ICM_PRECISION_WORKBENCH__.navigate('spills','assessment',true);
      window.touchTrace={clicks:0,events:[]};
      const cap=()=>{const el=document.getElementById('runSpillsBtn'),b=el.getBoundingClientRect();
        return {y:b.y,x:b.x,h:b.height,w:b.width,header:document.querySelector('.topbar').getBoundingClientRect().height,hidden:document.getElementById('globalOperation')?.hidden??true};};
      for(const type of ['pointerdown','pointerup','pointercancel','lostpointercapture','touchstart','touchend','touchcancel','click'])document.addEventListener(type,event=>{
        window.touchTrace.events.push({type,target:event.target.id||event.target.tagName,at:performance.now(),state:cap(),clientY:event.clientY});
      },true);
      document.addEventListener('pointerdown',event=>{
        if(!event.target.closest('#runSpillsBtn'))return;
        window.touchTrace.pointerType=event.pointerType;window.touchTrace.before=cap();
        operationUpdate('Touch fixture background work',null,'Started during real emulated touch tap.');
        window.touchTrace.held=cap();
      },true);
      document.addEventListener('click',event=>{
        if(event.target.closest('#runSpillsBtn')){event.preventDefault();event.stopImmediatePropagation();window.touchTrace.clicks++;}
      },true);
    });
    await touchPage.locator('#runSpillsBtn').tap();await touchPage.waitForFunction(()=>!document.getElementById('globalOperation').hidden);
    await touchPage.waitForFunction(()=>window.touchTrace.events.some(e=>e.type==='click'),null,{timeout:1800}).catch(()=>{});
    touchTrace=await touchPage.evaluate(()=>window.touchTrace);
    verify('Chromium mobile emulation actual touch pointer',touchTrace.pointerType,'touch');
    verify('touch tap retains header and pressed action geometry',JSON.stringify(touchTrace.before)===JSON.stringify(touchTrace.held),true);
    verify('touch tap delivers original click once',touchTrace.clicks,1);
    const click=touchTrace.events.find(event=>event.type==='click');
    verify('touch compatibility click sees same original header and target geometry',Boolean(click&&JSON.stringify(click.state)===JSON.stringify(touchTrace.before)),true);
    touchGuard.assertClean();await touchContext.close();
  }
  await fs.writeFile(root+'/operation-activation.json',JSON.stringify({records,touchTrace},null,2));
  assert.deepEqual(errors,[]);guard.assertClean();assert.deepEqual(failures,[]);console.log('OPERATION_ACTIVATION_PASS '+engine);
}finally{await browser.close();}
