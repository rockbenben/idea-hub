import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';

const execAsync = promisify(exec);

// 1. Fetch all items from remote D1
console.log('Fetching items from remote D1...');
const { stdout: d1Output } = await execAsync(
  'npx wrangler d1 execute 365-idea-hub --remote --command "SELECT id, number, product_name, github_url, votes_count, status FROM items WHERE status = \'delivered\' ORDER BY CAST(number AS INTEGER), id" --json'
);

const d1Data = JSON.parse(d1Output);
const items = d1Data[0].results;
console.log(`Found ${items.length} delivered items in D1.`);

function parseGitHubRepo(url) {
  if (!url) return null;
  const m = url.match(/https?:\/\/github\.com\/([^/]+)\/([^/#?]+)/);
  if (!m) return null;
  let owner = m[1];
  let repo = m[2];
  if (repo.endsWith('.git')) repo = repo.slice(0, -4);
  return { owner, repo, fullName: `${owner}/${repo}` };
}

const starsCache = new Map();

async function getStars(fullName) {
  if (starsCache.has(fullName)) return starsCache.get(fullName);

  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const { stdout } = await execAsync(`gh api repos/${fullName} --jq .stargazers_count`);
      const stars = parseInt(stdout.trim(), 10);
      if (!isNaN(stars)) {
        starsCache.set(fullName, stars);
        return stars;
      }
    } catch (err) {
      console.warn(`  [Attempt ${attempt}/3] ${fullName} failed: ${err.message?.split('\n')[0]}`);
      if (attempt < 3) {
        await new Promise(r => setTimeout(r, 2000));
      }
    }
  }
  return null;
}

async function main() {
  const updates = [];

  for (const item of items) {
    const repoInfo = parseGitHubRepo(item.github_url);
    if (!repoInfo) {
      console.log(`[Item #${item.id} - ${item.number || 'N/A'}] No GitHub URL or unparseable: ${item.github_url}`);
      continue;
    }

    const stars = await getStars(repoInfo.fullName);
    if (stars !== null) {
      updates.push({
        id: item.id,
        number: item.number,
        product_name: item.product_name,
        repo: repoInfo.fullName,
        oldCount: item.votes_count,
        newCount: stars,
      });
      console.log(`[#${item.number}] ${item.product_name} (${repoInfo.fullName}) -> ${stars} stars (was ${item.votes_count})`);
    } else {
      console.error(`ERROR: Could not get stars for #${item.number} ${repoInfo.fullName}`);
    }
  }

  console.log('\n--- Summary of Differences ---');
  for (const u of updates) {
    const changed = u.oldCount !== u.newCount ? '=> CHANGED' : '(unchanged)';
    console.log(
      `ID ${String(u.id).padStart(2)} | #${(u.number || 'N/A').padEnd(3)} | ${(u.product_name || 'N/A').padEnd(22)} | ${u.repo.padEnd(38)} | Old: ${String(u.oldCount).padStart(3)} -> New: ${String(u.newCount).padStart(3)} ${changed}`
    );
  }

  // Generate SQL file
  const sqlLines = [
    '-- Update votes_count to current GitHub stars',
    '-- Generated at: ' + new Date().toISOString(),
    '',
  ];
  for (const u of updates) {
    sqlLines.push(`UPDATE items SET votes_count = ${u.newCount} WHERE id = ${u.id};`);
  }

  fs.writeFileSync('scripts/update-stars.sql', sqlLines.join('\n') + '\n');
  console.log(`\nGenerated scripts/update-stars.sql with ${updates.length} statements.`);
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
