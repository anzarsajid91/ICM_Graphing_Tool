// Capture the production issue while the Print invocation is armed, then
// mount the captured copy for Chromium's separate layout/PDF inspection.
export async function captureSpillPrint(page){
  await page.evaluate(()=>{
    const print=window.print;
    window.print=()=>{
      window.print=print;
      const doc=document.getElementById('spillMatrixPrintDocument');
      window.spillPrintCapture={
        document:doc?.cloneNode(true),
        style:[...document.head.querySelectorAll('style')].find(node=>node.textContent.startsWith('@page spillMatrix{'))?.cloneNode(true),
      };
    };
  });
  await page.locator('#spillMatrixPrint').click();
  await page.waitForFunction(()=>window.spillPrintCapture&&!document.getElementById('spillMatrixPrintDocument'));
  await page.evaluate(()=>{
    const {document:issued,style}=window.spillPrintCapture;
    delete window.spillPrintCapture;
    if(!issued||!style||!issued.textContent.includes('Basis frozen at issue'))
      throw Error('No scope-bound spill print was issued');
    document.body.append(issued);
    document.head.append(style);
    document.body.classList.add('spill-matrix-printing');
    const dispose=()=>{issued.remove();style.remove();document.body.classList.remove('spill-matrix-printing');};
    // Playwright's separate PDF may dispatch afterprint before the fixture is
    // finished inspecting the captured copy.
    window.disposeSpillPrintCapture=dispose;
  });
}
export async function disposeSpillPrint(page){
  await page.evaluate(()=>{window.disposeSpillPrintCapture();delete window.disposeSpillPrintCapture;});
}
