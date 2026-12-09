const renderSOPCatalogBase = renderSOPCatalog;
renderSOPCatalog = function (): void {
  renderSOPCatalogBase();
  const success = document.querySelector('.overview-metric.success span');
  if (success) success.textContent = '成功完成的运行';
  const successSmall = document.querySelector('.overview-metric.success small');
  if (successSmall) successSmall.textContent = '累计成功次数';
};
boot().catch((e: unknown) => {
  finishBootLoader();
  const msg = e instanceof Error ? e.message : String((e as { message?: unknown } | null)?.message ?? '');
  document.body.innerHTML = `<pre style="padding:30px">启动失败：${escapeHTML(msg)}</pre>`;
});
