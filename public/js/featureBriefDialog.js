import { featureBrief, featureSymbols, formatFeatureBrief } from '../../shared/featureBrief.js';
import { escapeHtml } from './html.js';
export function showFeatureBrief(repo, path, browserFolder, toast) {
    const origin = document.activeElement;
    const symbols = featureSymbols(repo.scan.files.find(file => file.path === path));
    const dialog = document.createElement('dialog');
    dialog.className = 'ui-settings-dialog feature-brief-dialog';
    dialog.setAttribute('aria-label', 'Feature build brief');
    dialog.innerHTML = `
    <form method="dialog" class="ui-settings-heading">
      <div><h2>Feature build brief</h2><p>${escapeHtml(path)}</p></div>
      <button class="btn btn-ghost">Close</button>
    </form>
    <div class="feature-brief-fields">
      <label>Scope <select data-scope class="text-input"><option value="">Entire file</option>${symbols.map((symbol, index) => `<option value="${index}">${escapeHtml(symbol.name)}${symbol.line ? ' · line ' + symbol.line : ''}</option>`).join('')}</select></label>
      <label>Build goal <textarea data-goal class="text-input" rows="2" maxlength="180" placeholder="What should the new project do?"></textarea></label>
    </div>
    <p data-provenance class="feature-brief-provenance"></p>
    <div data-evidence></div>
    <div class="feature-brief-actions">
      <button class="btn btn-ink" type="button" data-copy>Copy brief</button>
      <button class="btn btn-outline" type="button" data-download>Download Markdown</button>
    </div>
    <textarea data-fallback aria-label="Markdown brief" class="text-input" rows="9" readonly hidden></textarea>`;
    const selector = dialog.querySelector('[data-scope]');
    const goal = dialog.querySelector('[data-goal]');
    const fallback = dialog.querySelector('[data-fallback]');
    const scope = { kind: browserFolder ? 'folder' : 'working-tree' };
    const build = () => featureBrief(repo, { path, symbol: selector.value === '' ? undefined : symbols[Number(selector.value)] }, scope);
    let brief = build();
    const render = () => {
        dialog.querySelector('[data-provenance]').textContent = brief.provenance;
        dialog.querySelector('[data-evidence]').innerHTML = brief.sections.map(section => `<section><h3>${escapeHtml(section.title)}</h3><ul>${section.items.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul></section>`).join('');
        fallback.hidden = true;
    };
    selector.onchange = () => { brief = build(); render(); };
    goal.oninput = () => { fallback.hidden = true; };
    dialog.querySelector('[data-copy]').onclick = async () => {
        const markdown = formatFeatureBrief(brief, goal.value);
        try {
            await navigator.clipboard.writeText(markdown);
            toast('Feature brief copied.');
        }
        catch {
            if (!dialog.open)
                return;
            fallback.value = markdown;
            fallback.hidden = false;
            fallback.focus();
            fallback.select();
        }
    };
    dialog.querySelector('[data-download]').onclick = () => {
        const url = URL.createObjectURL(new Blob([formatFeatureBrief(brief, goal.value)], { type: 'text/markdown;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'onboarder-feature-brief.md';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    dialog.addEventListener('close', () => {
        dialog.remove();
        if (origin instanceof HTMLElement)
            origin.focus();
    }, { once: true });
    render();
    document.body.append(dialog);
    dialog.showModal();
    goal.focus();
}
//# sourceMappingURL=featureBriefDialog.js.map