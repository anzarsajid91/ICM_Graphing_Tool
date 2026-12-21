import assert from 'node:assert/strict';
import {chromium,firefox} from 'playwright';
import {browserLaunchOptions,browserContextOptions} from './browser-environment.mjs';
import {installPrivacyGuard} from './privacy-network.mjs';
import {nativeNetwork} from './network-route-fixture.mjs';

const browserName=process.env.ICM_BROWSER||'chromium',base=process.env.ICM_BASE_URL||'http://127.0.0.1:8000/';
const browser=await {chromium,firefox}[browserName].launch(browserLaunchOptions());
const context=await browser.newContext({...browserContextOptions(),viewport:{width:1366,height:900}});
const guard=installPrivacyGuard(context,base),page=await context.newPage(),errors=[];
page.on('pageerror',error=>errors.push(error.message));
try {
  await guard.navigate(page,base);
  await page.getByRole('link',{name:'Open network schematic'}).click();
  await page.setInputFiles('#nsLoadInput',{name:'synthetic-network.csv',mimeType:'text/csv',buffer:Buffer.from(nativeNetwork)});
  await page.check('#nsContextUnits');await page.click('#nsContextApply');
  await page.click('#nsEdit');
  const id=await page.evaluate(()=>ICMNetworkSchematic.snapshot().edges.find(e=>e.name==='B.1').id);
  const edge=page.locator('[data-ns-edge]').filter({has:page.locator('[data-ns-edge-label]',{hasText:'B.1'})});
  const label=edge.locator('[data-ns-edge-label]');
  // Edit mode rebuilds the SVG. Resolve the current hit target through Playwright's
  // actionability checks so a redraw during scrolling cannot leave a detached label.
  const target=await page.evaluate(id=>'[data-ns-edge-label-hit="'+CSS.escape(id)+'"]',id);
  await page.locator(target).hover({trial:true});
  const read=()=>page.evaluate(id=>{const edge=[...document.querySelectorAll('[data-ns-edge]')].find(e=>e.dataset.nsEdge===id),label=edge.querySelector('[data-ns-edge-label]');return {x:Number(label.getAttribute('x')),y:Number(label.getAttribute('y')),path:edge.querySelector('[data-ns-wire]').getAttribute('d')};},id);
  const before=await read(),box=await label.boundingBox();assert(box);
  const hit={x:box.x+box.width/2,y:box.y+box.height/2};
  assert.equal(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.dataset.nsEdgeLabelHit,hit),id,'label center must target its editable label');
  await page.mouse.move(hit.x,hit.y);await page.mouse.down();
  await page.mouse.move(hit.x+8,hit.y+4);await page.waitForTimeout(100);
  const during=await read();
  assert.equal(await page.evaluate(({x,y})=>document.elementFromPoint(x+8,y+4)?.dataset.nsEdgeLabelHit,hit),id,'label target must follow the drag');
  await page.mouse.up();await page.waitForTimeout(100);const after=await read();
  for(const state of [during,after]){assert.equal(state.path,before.path,'wire must not change while dragging its label');assert(Math.abs(state.x-before.x-8)<.1);assert(Math.abs(state.y-before.y-4)<.1);}
  const saved=await page.evaluate(id=>ICMNetworkSchematic.snapshot().edges.find(e=>e.id===id),id);
  assert.deepEqual(saved.labelOffset,{x:8,y:4});assert.equal((saved.bends||[]).length,0);
  assert.deepEqual(errors,[]);guard.assertClean();console.log('NETWORK_EDIT_LABEL_PASS',browserName,JSON.stringify({before,during,after}));
} finally {await browser.close();}
