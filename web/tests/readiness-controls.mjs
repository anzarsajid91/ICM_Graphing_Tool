// Use the same contextual confirmation controls as an engineer reviewing synthetic records.
export async function confirmReviewedClock(page, { target = '#comparisonBasisNotice', scenarios = [], rainfall = false } = {}) {
  const panel = page.locator(target);
  const details = panel.locator('details');
  await details.waitFor();
  if (!await details.evaluate(element => element.open)) await details.locator('summary').click();
  await panel.getByText(/^Time basis · /).waitFor();

  const confirmation = panel.locator('[data-readiness-confirm="clock"]');
  const scenario = panel.getByLabel('Comparison scenario');
  let keys=scenarios.length?scenarios:[null];
  if(rainfall&&await scenario.count())keys=await scenario.locator('option').evaluateAll(options=>options.map(option=>option.value));
  for (const key of keys) {
    if (key && await scenario.count()) await scenario.selectOption(key);
    if (await confirmation.count()) {
      if (!await details.evaluate(element => element.open)) await details.locator('summary').click();
      await confirmation.click();
      await panel.getByText('Time basis · Engineer confirmed',{exact:true}).waitFor();
    }
  }
}


export async function openSpillExclusions(page) {
  const summary=page.getByText('Exclusions and interpolation',{exact:true});
  if(!await summary.evaluate(element=>element.parentElement.open))await summary.click();
}

export async function openTimeSeriesRainfallSettings(page){
  const panel=page.locator('#pwTimeSeriesEventSurface');
  if(!await panel.evaluate(node=>node.open))await panel.locator(':scope > summary').click();
}
