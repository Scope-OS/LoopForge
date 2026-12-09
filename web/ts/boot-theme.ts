// Loaded synchronously from <head> (CSP forbids inline scripts) so the first paint already has the right theme.
// Read-only mirror of readThemePreference/resolvedTheme in app.js; app.js still migrates and clears the legacy key.
(function () {
  type ThemeChoice = 'light' | 'dark' | 'system';
  type ResolvedTheme = 'light' | 'dark';
  var theme: ResolvedTheme = 'light';
  try {
    var valid = function (value: string | null): value is ThemeChoice {
      return value === 'light' || value === 'dark' || value === 'system';
    };
    var preference = localStorage.getItem('agentflow.theme.v3');
    if (!valid(preference)) preference = localStorage.getItem('agentflow.native-chat.theme');
    if (!valid(preference)) preference = localStorage.getItem('loopforge.theme.v3');
    var choice: ThemeChoice = valid(preference) ? preference : 'light';
    theme = choice === 'system' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : choice;
  } catch (e) { theme = 'light'; }
  document.documentElement.dataset.theme = theme;
})();
