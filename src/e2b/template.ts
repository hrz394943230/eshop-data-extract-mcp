// E2B sandbox template definition for run_python_on_data.
//
// We base off the official `code-interpreter-v1` template so that the
// Jupyter kernel service (port 49999) that @e2b/code-interpreter's
// Sandbox.runCode() talks to is preserved. On top of that we:
//
//   - apt-install `fonts-noto-cjk` so matplotlib can render Chinese labels
//   - pip-install pandas / numpy / pyarrow / openpyxl / matplotlib / seaborn
//   - drop a matplotlibrc that makes Noto Sans CJK the default font family
//     (for both the `user` home dir, which is where the jupyter kernel runs,
//     and /root for any root-run sanity checks)
//   - refresh the font cache via fc-cache
//
// Intentionally NOT installed: scipy, scikit-learn — first version stays
// lean; we can add them later if real usage demands them.

import { Template } from 'e2b';

/** Hardcoded template alias. First version; not env-configurable on purpose. */
export const TEMPLATE_NAME = 'eshop-chat-with-data';

/**
 * Raw matplotlibrc contents. Using `\n`-delimited heredoc-free form so the
 * shell command below stays portable.
 */
const MATPLOTLIBRC = [
  'font.family: Noto Sans CJK SC, Noto Sans CJK JP, sans-serif',
  'axes.unicode_minus: False',
].join('\\n');

export const template = Template()
  .fromTemplate('code-interpreter-v1')
  .aptInstall(['fonts-noto-cjk'])
  .pipInstall([
    'pandas',
    'numpy',
    'pyarrow',
    'openpyxl',
    'matplotlib',
    'seaborn',
  ])
  .runCmd([
    'mkdir -p /home/user/.config/matplotlib /root/.config/matplotlib',
    `printf '${MATPLOTLIBRC}\\n' | tee /home/user/.config/matplotlib/matplotlibrc /root/.config/matplotlib/matplotlibrc > /dev/null`,
    'chown -R user:user /home/user/.config || true',
    'fc-cache -f -v',
  ]);
