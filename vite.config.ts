import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, Plugin} from 'vite';

function resolveLiquidIncludes(
  content: string,
  includesDir: string,
  effectiveIsHome: boolean,
  includeVars: Record<string, string> = {},
  depth = 0
): string {
  if (depth > 6) return content;

  let processed = content;

  // Handle {% if page.is_home %} ... {% endif %}
  processed = processed.replace(/{%\s*if\s+page\.is_home\s*%}([\s\S]*?){%\s*endif\s*%}/g, (_, inner) => {
    return effectiveIsHome ? inner : '';
  });

  // Handle {% if include.KEY %} ... {% else %} ... {% endif %} and {% if include.KEY %} ... {% endif %}
  processed = processed.replace(
    /{%\s*if\s+include\.([a-zA-Z0-9_]+)\s*%}([\s\S]*?){%\s*endif\s*%}/g,
    (_, key, body) => {
      const val = includeVars[key];
      const isTruthy = Boolean(val && val !== 'false' && val !== 'nil');
      const parts = body.split(/{%\s*else\s*%}/);
      if (parts.length > 1) {
        return isTruthy ? parts[0] : parts[1];
      }
      return isTruthy ? body : '';
    }
  );

  // Handle {{ include.KEY }}
  processed = processed.replace(/{{\s*include\.([a-zA-Z0-9_]+)\s*}}/g, (_, key) => {
    return includeVars[key] ?? '';
  });

  // Handle {% include filename.html [param="value" ...] %}
  processed = processed.replace(
    /{%\s*include\s+([a-zA-Z0-9_\-\.]+)([\s\S]*?)%}/g,
    (match, filename, rawArgs) => {
      const filePath = path.resolve(includesDir, filename);
      if (!fs.existsSync(filePath)) return match;

      const parsedVars: Record<string, string> = {};
      if (rawArgs && rawArgs.trim()) {
        const argRegex = /([a-zA-Z0-9_]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s%]+))/g;
        let argMatch: RegExpExecArray | null;
        while ((argMatch = argRegex.exec(rawArgs)) !== null) {
          parsedVars[argMatch[1]] = argMatch[2] ?? argMatch[3] ?? argMatch[4] ?? '';
        }
      }

      const fileContent = fs.readFileSync(filePath, 'utf-8');
      return resolveLiquidIncludes(fileContent, includesDir, effectiveIsHome, parsedVars, depth + 1);
    }
  );

  return processed;
}

function jekyllIncludesPlugin(): Plugin {
  return {
    name: 'vite-plugin-jekyll-includes',
    transformIndexHtml(html: string, ctx) {
      const isRootIndex = ctx?.filename ? path.resolve(ctx.filename) === path.resolve(__dirname, 'index.html') : true;
      const fmMatch = html.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
      const effectiveIsHome = fmMatch ? /is_home:\s*true/.test(fmMatch[1]) : isRootIndex;

      // Strip YAML Front Matter if present at the top
      const stripped = html.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
      const includesDir = path.resolve(__dirname, '_includes');
      let resolved = resolveLiquidIncludes(stripped, includesDir, effectiveIsHome);

      const gaIncludePath = path.resolve(includesDir, 'google-analytics.html');
      if (
        fs.existsSync(gaIncludePath) &&
        !resolved.includes('G-J548TYS65P') &&
        /<head[^>]*>/i.test(resolved)
      ) {
        const gaSnippet = fs.readFileSync(gaIncludePath, 'utf-8').trim();
        resolved = resolved.replace(/<head([^>]*)>/i, `<head$1>\n    ${gaSnippet.replace(/\n/g, '\n    ')}`);
      }

      return resolved;
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [jekyllIncludesPlugin(), react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâ€”file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    build: {
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          terms: path.resolve(__dirname, 'terms/index.html'),
          privacypolicy: path.resolve(__dirname, 'privacypolicy/index.html'),
          deleteAccount: path.resolve(__dirname, 'delete-account/index.html'),
          blogClimbingHolds: path.resolve(__dirname, 'blog/climbing-hold-types-guide/index.html'),
          blog: path.resolve(__dirname, 'blog/index.html'),
          reviews: path.resolve(__dirname, 'reviews/index.html'),
        },
      },
    },
  };
});
