// Use the same contextual confirmation controls as an engineer reviewing synthetic records.
export async function confirmReviewedClock(page, { target = '#comparisonBasisNotice', scenarios = [] } = {}) {
  const panel = page.locator(target);
  const details = panel.locator('details');
  await details.waitFor();
  if (!await details.evaluate(element => element.open)) await details.locator('summary').click();
  await panel.getByText(/^Time basis · /).waitFor();

  const confirmation = panel.locator('[data-readiness-confirm="clock"]');
  const scenario = panel.getByLabel('Comparison scenario');
  for (const key of scenarios.length ? scenarios : [null]) {
    if (key && await scenario.count()) await scenario.selectOption(key);
    if (await confirmation.count()) {
      if (!await details.evaluate(element => element.open)) await details.locator('summary').click();
      await confirmation.click();
      await panel.getByText('Time basis · Engineer confirmed',{exact:true}).waitFor();
    }
  }
}
