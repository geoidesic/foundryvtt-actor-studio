import fs from 'fs';
import { execSync } from 'child_process';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

// Get the current directory of the script
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const nodeMajor = Number.parseInt(process.versions.node.split('.')[0], 10);
if (!Number.isFinite(nodeMajor) || nodeMajor < 22) {
    console.error(`❌ release.js requires Node.js >= 22 (found v${process.versions.node}). Run: nvm use 24`);
    process.exit(1);
}

if (typeof globalThis.fetch !== 'function') {
    console.error('❌ Global fetch is unavailable. Use Node.js >= 22.');
    process.exit(1);
}

// Define paths to package.json and module.json
const packageJsonPath = path.join(__dirname, 'package.json');
const moduleJsonPath = path.join(__dirname, 'module.json');
const REPO_BASE = 'https://github.com/geoidesic/foundryvtt-actor-studio';
const GH_REPO = 'geoidesic/foundryvtt-actor-studio';
const NEXT_MANIFEST_URL = 'https://raw.githubusercontent.com/geoidesic/foundryvtt-actor-studio/next/module.json';
const STABLE_MANIFEST_URL = `${REPO_BASE}/releases/latest/download/module.json`;

const args = process.argv.slice(2);
const suffixArg = args.find((arg) => arg.startsWith('--suffix='));
const suffixArgIndex = args.indexOf('--suffix');
const suffixFromEquals = suffixArg ? suffixArg.split('=')[1] : null;
const suffixFromPositional = suffixArgIndex !== -1 ? args[suffixArgIndex + 1] : null;
const releaseSuffix = suffixFromEquals || suffixFromPositional || null;
const isSuffixRelease = Boolean(releaseSuffix);
const isDraft = args.includes('draft') || args.includes('--draft');
const isPreRelease = args.includes('pre') || args.includes('--pre');
const isFinalize = args.includes('finalize') || args.includes('--finalize');
const isDryRun = args.includes('--dry-run') || args.includes('--dryrun');
const isForce = args.includes('--force');
const versionType = args.find((arg, index) => {
    if (arg.startsWith('--')) return false;
    if (['draft', 'pre', 'finalize'].includes(arg)) return false;
    if (suffixArgIndex !== -1 && index === suffixArgIndex + 1) return false;
    return ['major', 'minor', 'patch'].includes(arg);
});
const isTestRelease = isDraft || isPreRelease;

/** Paths that may differ on aura (Foundry 12 / older toolchain pins). Everything else must match main. */
const AURA_DEP_PATHS = ['package.json', 'bun.lock'];

const reinstallDependenciesForBranch = (branchName) => {
    const nodeModulesPath = path.join(__dirname, 'node_modules');
    console.log(`🧹 ${branchName}: removing node_modules to ensure clean dependencies...`);
    try {
        // Use shell rm -rf which is more forgiving than fs.rmSync on macOS
        execSync(`rm -rf "${nodeModulesPath}"`);
        console.log(`✅ Successfully removed node_modules`);
    } catch (error) {
        console.log(`⚠️  Could not remove node_modules (files in use): ${error.message}`);
        console.log(`   Will run bun install - it will update what changed`);
    }
    console.log(`📦 ${branchName}: running bun install...`);
    execSync('bun install', { stdio: 'inherit' });
};

const gitOut = (cmd) => execSync(cmd, { encoding: 'utf8' }).toString().trim();

const pathExistsInRef = (ref, filePath) => {
    try {
        execSync(`git cat-file -e ${ref}:${filePath}`, { stdio: 'pipe' });
        return true;
    } catch {
        return false;
    }
};

const mainDeletedPath = (filePath) => {
    try {
        const out = execSync(`git log main --diff-filter=D --summary -- ${JSON.stringify(filePath)}`, {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
        }).toString().trim();
        return Boolean(out);
    } catch {
        return false;
    }
};

/**
 * Tip-tree non-dep drift between main and aura (excludes package.json / bun.lock).
 * @returns {{ status: string, file: string }[]}
 */
const listAuraNonDepTipDrift = () => {
    const raw = gitOut(
        "git diff --name-status main aura -- . ':(exclude)package.json' ':(exclude)bun.lock'"
    );
    if (!raw) return [];
    return raw.split('\n').filter(Boolean).map((line) => {
        const tab = line.indexOf('\t');
        return { status: line.slice(0, tab).trim(), file: line.slice(tab + 1).trim() };
    });
};

/**
 * Promote aura tip non-dep changes onto main.
 * - Modified on both: take aura's version
 * - Only on aura: take it unless main intentionally deleted it (stale merge residue)
 * - Only on main: ignore (aura rebuild will restore)
 */
const promoteAuraNonDepCommitsOntoMain = ({ dryRun = false } = {}) => {
    const drift = listAuraNonDepTipDrift();
    if (!drift.length) {
        console.log('✅ No non-dependency tip drift between main and aura');
        return;
    }

    console.log(`📥 Non-dependency tip drift (main → aura):`);
    for (const { status, file } of drift) {
        console.log(`   ${status}\t${file}`);
    }

    const toCheckout = [];
    const skipped = [];
    for (const { status, file } of drift) {
        if (status.startsWith('M')) {
            toCheckout.push(file);
            continue;
        }
        if (status.startsWith('A')) {
            // Present on aura, absent on main
            if (mainDeletedPath(file)) {
                skipped.push(`${file} (deleted on main — will drop on aura rebuild)`);
            } else {
                toCheckout.push(file);
            }
            continue;
        }
        if (status.startsWith('D')) {
            skipped.push(`${file} (missing on aura — main keeps it; rebuild restores)`);
            continue;
        }
        console.error(`❌ Unhandled diff status ${status} for ${file}`);
        process.exit(1);
    }

    if (skipped.length) {
        console.log('⏭️  Skipping:');
        for (const line of skipped) console.log(`   ${line}`);
    }

    if (!toCheckout.length) {
        console.log('✅ Nothing to promote onto main');
        return;
    }

    if (dryRun) {
        console.log('🔍 Would promote onto main:');
        for (const file of toCheckout) console.log(`   ${file}`);
        return;
    }

    if (gitOut('git branch --show-current') !== 'main') {
        execSync('git checkout main', { stdio: 'inherit' });
    }

    for (const file of toCheckout) {
        console.log(`🍒 Promoting ${file} from aura → main`);
        execSync(`git checkout aura -- ${JSON.stringify(file)}`, { stdio: 'inherit' });
    }

    const dirty = gitOut('git status --porcelain');
    if (dirty) {
        execSync(`git add ${toCheckout.map((f) => JSON.stringify(f)).join(' ')}`, { stdio: 'inherit' });
        const msgPath = path.join(os.tmpdir(), `gas-aura-promote-${process.pid}.txt`);
        fs.writeFileSync(
            msgPath,
            'chore: promote aura non-dependency changes onto main\n\n'
            + 'Caught tip drift before release so aura can hard-reset onto main.\n'
        );
        execSync(`git commit -F ${JSON.stringify(msgPath)}`, { stdio: 'inherit' });
        try {
            fs.unlinkSync(msgPath);
        } catch {
            // ignore
        }
    }
};

/**
 * Rebuild aura as: hard reset to main + one commit restoring aura dep pins.
 * Force-pushes aura. Leaves aura at most one commit ahead of main.
 */
const rebuildAuraFromMain = ({ dryRun = false } = {}) => {
    console.log(dryRun
        ? '🔍 Would rebuild aura from main (reset + dep-pin commit + force-push)'
        : '🔄 Rebuilding aura from main (hard reset + dependency pin commit)...');

    if (dryRun) {
        const drift = listAuraNonDepTipDrift().filter(({ status, file }) => {
            if (status.startsWith('A') && mainDeletedPath(file)) return false;
            if (status.startsWith('D')) return false;
            return true;
        });
        if (drift.length) {
            console.log('🔍 Blocked until this non-dep tip drift is promoted onto main:');
            for (const { status, file } of drift) console.log(`   ${status}\t${file}`);
        }
        const depDiff = gitOut('git diff --stat main aura -- package.json bun.lock');
        console.log(depDiff ? `🔍 Dep overlay:\n${depDiff}` : '🔍 No package.json/bun.lock diff (aura tip would equal main)');
        return;
    }

    // After promote, only stale "aura-only" residue (e.g. main deletions) may remain.
    const blocking = listAuraNonDepTipDrift().filter(({ status, file }) => {
        if (status.startsWith('A') && mainDeletedPath(file)) return false;
        if (status.startsWith('D')) return false;
        return true;
    });
    if (blocking.length) {
        console.error('❌ Cannot rebuild aura: non-dependency tip drift still vs main:');
        for (const { status, file } of blocking) {
            console.error(`   ${status}\t${file}`);
        }
        console.error('Promote those paths onto main first, then re-run.');
        process.exit(1);
    }

    execSync('git fetch origin main aura', { stdio: 'inherit' });

    // Ensure local main (including any commits we just promoted) is on the remote
    // before aura is reset onto it.
    execSync('git checkout main', { stdio: 'inherit' });
    execSync('git push origin main', { stdio: 'inherit' });

    execSync('git checkout aura', { stdio: 'inherit' });
    execSync('git reset --hard origin/aura', { stdio: 'inherit' });

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gas-aura-deps-'));
    for (const file of AURA_DEP_PATHS) {
        if (fs.existsSync(path.join(__dirname, file))) {
            fs.copyFileSync(path.join(__dirname, file), path.join(tmpDir, file));
        }
    }

    execSync('git reset --hard main', { stdio: 'inherit' });

    const mainPkgPath = path.join(__dirname, 'package.json');
    const mainVersion = JSON.parse(fs.readFileSync(mainPkgPath, 'utf8')).version;

    for (const file of AURA_DEP_PATHS) {
        const saved = path.join(tmpDir, file);
        if (!fs.existsSync(saved)) continue;
        fs.copyFileSync(saved, path.join(__dirname, file));
    }

    // Keep aura package.json version aligned with main; pins stay from the overlay.
    if (fs.existsSync(path.join(tmpDir, 'package.json'))) {
        const auraPkg = JSON.parse(fs.readFileSync(mainPkgPath, 'utf8'));
        auraPkg.version = mainVersion;
        fs.writeFileSync(mainPkgPath, `${JSON.stringify(auraPkg, null, 4)}\n`);
    }

    const dirty = gitOut('git status --porcelain');
    if (dirty) {
        execSync('git add package.json bun.lock', { stdio: 'inherit' });
        const messagePath = path.join(tmpDir, 'COMMIT_MSG');
        fs.writeFileSync(
            messagePath,
            'chore(aura): Foundry 12 dependency pins\n\n'
            + 'Reset aura onto main and restore package.json / bun.lock pins so aura stays at most one commit ahead.\n'
        );
        execSync(`git commit -F ${JSON.stringify(messagePath)}`, { stdio: 'inherit' });
    } else {
        console.log('ℹ️  No dependency pin diff vs main — aura tip matches main');
    }

    execSync('git push --force-with-lease origin aura', { stdio: 'inherit' });
    reinstallDependenciesForBranch('aura');

    try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
        // ignore temp cleanup failures
    }
};

// Check for uncommitted changes (must be before any branch switching or merging)
if (!isDryRun) {
    try {
        const gitStatus = execSync('git status --porcelain').toString().trim();
        if (gitStatus) {
            console.error('❌ There are uncommitted changes in your working directory:');
            console.error(gitStatus);
            console.error('Please commit or stash your changes before running a release.');
            process.exit(1);
        }
    } catch (error) {
        console.error('❌ Error checking git status:', error.message);
        process.exit(1);
    }
}

if (suffixArgIndex !== -1 && !suffixFromPositional) {
    console.error('❌ --suffix requires a value. Example: --suffix aura');
    process.exit(1);
}

if (!versionType && !isSuffixRelease) {
    console.error('Usage: node release.js <major|minor|patch> [draft|pre|finalize] [--suffix <name>] [--force] [--dry-run]');
    console.error('');
    console.error('Release Types:');
    console.error('  (none)    - Public release on main branch (triggers GitHub Actions)');
    console.error('  draft     - Draft release on next branch (private, triggers GitHub Actions)');
    console.error('  pre       - Pre-release on next branch (public preview, triggers GitHub Actions)');
    console.error('  finalize  - Promote current pre-release to final release (explicit only)');
    console.error('  --suffix  - Special branch pre-release (no version/file bump, never latest)');
    console.error('  --force   - Optional alias for suffix re-publish (suffix auto-replaces existing tags)');
    console.error('  --dry-run - Preview what would happen without making any changes');
    console.error('');
    console.error('Examples:');
    console.error('  node release.js patch              # Public release');
    console.error('  node release.js patch --dry-run    # Preview release without executing');
    console.error('  node release.js patch finalize     # Finalize pre-release (2.3.0-beta.3 → 2.3.0)');
    console.error('  node release.js minor draft        # Private draft for internal testing');
    console.error('  node release.js major pre          # Public pre-release for beta testing');
    console.error('  node release.js --suffix aura      # Pre-release tag 2.9.5-aura from aura branch');
    console.error('  node release.js --suffix aura --force  # Re-publish existing 2.9.5-aura tag');
    process.exit(1);
}

// Validate version type
const validTypes = ['major', 'minor', 'patch'];
if (!isSuffixRelease && !validTypes.includes(versionType)) {
    console.error(`Invalid version type: ${versionType}. Valid types are: ${validTypes.join(', ')}`);
    console.error('Usage: node release.js <major|minor|patch> [draft|pre|finalize] [--suffix <name>] [--dry-run]');
    process.exit(1);
}

if (isSuffixRelease && !/^[0-9A-Za-z][0-9A-Za-z.-]*$/.test(releaseSuffix)) {
    console.error(`❌ Invalid suffix "${releaseSuffix}". Use letters, numbers, dots, or dashes.`);
    process.exit(1);
}

// Validate that only one release type is specified
const releaseModifiers = [isDraft, isPreRelease, isFinalize].filter(Boolean);
if (releaseModifiers.length > 1) {
    console.error('❌ Cannot specify multiple release modifiers (draft/pre/finalize). Choose one.');
    process.exit(1);
}

if (isSuffixRelease && releaseModifiers.length > 0) {
    console.error('❌ Cannot combine --suffix with draft/pre/finalize. Suffix releases are pre-release only.');
    process.exit(1);
}

if (isForce && !isSuffixRelease) {
    console.error('❌ Cannot use --force without --suffix. Force overwrite is suffix-release only.');
    process.exit(1);
}

const tagExists = (tag) => {
    try {
        execSync(`git rev-parse ${tag}`, { stdio: 'pipe' });
        return true;
    } catch {
        return false;
    }
};

const remoteTagExists = (tag) => {
    try {
        const output = execSync(`git ls-remote --tags origin refs/tags/${tag}`, { stdio: 'pipe' }).toString().trim();
        return output.length > 0;
    } catch {
        return false;
    }
};

const replaceExistingSuffixRelease = (tag, dryRun = false) => {
    const prefix = dryRun ? '🔍 Would' : '🔄';
    const repoFlag = `-R ${GH_REPO}`;

    console.log(`${prefix} delete existing GitHub release ${tag} (if present)`);
    if (!dryRun) {
        let releaseExists = false;
        try {
            execSync(`gh release view ${tag} ${repoFlag}`, { stdio: 'pipe' });
            releaseExists = true;
        } catch {
            releaseExists = false;
        }

        if (releaseExists) {
            try {
                execSync(`gh release delete ${tag} -y ${repoFlag}`, { stdio: 'inherit' });
                console.log(`✅ Deleted GitHub release ${tag}`);
            } catch (error) {
                console.error(`❌ Failed to delete GitHub release ${tag}: ${error.message}`);
                process.exit(1);
            }
        } else {
            console.log(`ℹ️  No GitHub release to delete for ${tag}`);
        }
    }

    if (tagExists(tag)) {
        console.log(`${prefix} delete local tag ${tag}`);
        if (!dryRun) {
            execSync(`git tag -d ${tag}`, { stdio: 'inherit' });
            console.log(`✅ Deleted local tag ${tag}`);
        }
    }

    if (remoteTagExists(tag)) {
        console.log(`${prefix} delete remote tag ${tag}`);
        if (!dryRun) {
            execSync(`git push origin :refs/tags/${tag}`, { stdio: 'inherit' });
            console.log(`✅ Deleted remote tag ${tag}`);
        }
    }
};

// Function to validate version format (including pre-release)
const isValidVersion = (version) => /^\d+\.\d+\.\d+(-\w+\.\d+)?$/.test(version);
const isStableVersion = (version) => /^\d+\.\d+\.\d+$/.test(version);

// Function to increment version with clear pre-release logic
const incrementVersion = (version, type, isPreRelease = false, isFinalize = false) => {
    if (!isValidVersion(version)) {
        console.error(`❌ Invalid version format: "${version}". Expected format: x.y.z or x.y.z-pre.n`);
        process.exit(1);
    }
    
    // Check if current version is already a pre-release
    const isCurrentlyPreRelease = /-beta\.(\d+)$/.test(version);
    const baseVersion = version.replace(/-.*$/, '');
    const currentBetaMatch = version.match(/-beta\.(\d+)$/);
    const currentBetaNumber = currentBetaMatch ? parseInt(currentBetaMatch[1], 10) : 0;
    
    const parts = baseVersion.split('.').map(Number);
    console.log(`📋 Current version: ${version}`);
    console.log(`📋 Base version parts: [${parts.join(', ')}]`);
    console.log(`📋 Is currently pre-release: ${isCurrentlyPreRelease}`);
    
    // Validate that all parts are valid numbers
    if (parts.some(part => isNaN(part))) {
        console.error(`❌ Version contains invalid numbers: "${version}". Resetting to 1.0.0`);
        parts[0] = 1;
        parts[1] = 0;
        parts[2] = 0;
    }
    
    let newVersion;

    if (isFinalize) {
        if (!isCurrentlyPreRelease) {
            console.error(`❌ Cannot finalize - current version ${version} is not a pre-release`);
            process.exit(1);
        }
        newVersion = baseVersion;
        console.log(`📋 Finalizing pre-release: ${version} → ${newVersion}`);
        console.log(`📋 Final new version: ${newVersion}`);
        return newVersion;
    }
    
    if (isPreRelease) {
        if (isCurrentlyPreRelease) {
            // Current version is already a pre-release, just increment beta number
            newVersion = `${baseVersion}-beta.${currentBetaNumber + 1}`;
            console.log(`📋 Incrementing beta: ${version} → ${newVersion}`);
        } else {
            // Current version is a release, increment base version and add beta.1
            switch (type) {
                case 'major':
                    parts[0]++;
                    parts[1] = 0;
                    parts[2] = 0;
                    break;
                case 'minor':
                    parts[1]++;
                    parts[2] = 0;
                    break;
                case 'patch':
                    parts[2]++;
                    break;
                default:
                    throw new Error('Invalid version type. Use major, minor, or patch.');
            }
            newVersion = `${parts.join('.')}-beta.1`;
            console.log(`📋 Creating first pre-release: ${version} → ${newVersion}`);
        }
    } else {
        // Current version is a release, increment normally
        switch (type) {
            case 'major':
                parts[0]++;
                parts[1] = 0;
                parts[2] = 0;
                break;
            case 'minor':
                parts[1]++;
                parts[2] = 0;
                break;
            case 'patch':
                parts[2]++;
                break;
            default:
                throw new Error('Invalid version type. Use major, minor, or patch.');
        }
        newVersion = parts.join('.');
        console.log(`📋 Normal release increment: ${version} → ${newVersion}`);
    }
    
    console.log(`📋 Final new version: ${newVersion}`);
    return newVersion;
};



const isIgnoredReleaseCommit = (subject) =>
    !subject ||
    /^(Release|chore: build and bump version)/i.test(subject) ||
    /^\d+\.\d+\.\d+ manifest$/i.test(subject) ||
    /^v\d+\.\d+\.\d+/i.test(subject) ||
    /^chore:\s*bump\b/i.test(subject);

const formatCommitDetailsForPrompt = (commits) =>
    commits.map((commit) => {
        const body = String(commit.body || '')
            .replace(/^Co-authored-by:.*$/gim, '')
            .replace(/https?:\/\/\S+/g, '')
            .trim();
        return `- ${commit.subject}${body ? `\n  ${body}` : ''}`;
    }).join('\n');

/**
 * Grouped release-note summarization (same approach as mnr-fe scripts/release.js):
 * - one heading per issue with a single #N
 * - bullets summarize outcomes without repeating issue numbers
 * - unlinked commits go under "Other changes"
 */
const RELEASE_NOTES_GROUP_PROMPT = (commits, context) => [
    'Write end-user release notes in clear, concise English.',
    'Summarize the actual outcomes in the commits below; do not repeat or list commit messages verbatim.',
    'Use no more than 5 short bullet points. Combine related commits into a single outcome instead of listing commits separately.',
    'Do not include a heading, issue number, author, file path, test detail, commit hash, or speculative language.',
    'Stay close to what the commits say. Do not invent product benefits (for example "smoother deployment" or "improved user experience") unless the commits state that effect.',
    'Only state concrete changes explicitly supported by the commit messages and bodies.',
    `Issue grouping context (title is not evidence): ${context}`,
    'Commits:',
    formatCommitDetailsForPrompt(commits),
].join('\n\n');

const getUnslothBaseUrl = () =>
    (process.env.UNSLOTH_STUDIO_URL || 'http://127.0.0.1:8888').replace(/\/$/, '');

// Function to check if Ollama is running
const checkOllamaStatus = async () => {
    try {
        const response = await fetch('http://127.0.0.1:11434/', {
            method: 'GET',
            signal: AbortSignal.timeout(5000),
        });
        return response.ok;
    } catch (error) {
        console.error('Ollama server is not running or unreachable:', error.message);
        return false;
    }
};

// Function to check if Unsloth Studio is running
const checkUnslothStatus = async () => {
    try {
        const response = await fetch(`${getUnslothBaseUrl()}/api/health`, {
            method: 'GET',
            signal: AbortSignal.timeout(5000),
        });
        return response.ok;
    } catch (error) {
        console.error('Unsloth Studio is not running or unreachable:', error.message);
        return false;
    }
};

const resolveUnslothApiKey = () => {
    if (process.env.UNSLOTH_API_KEY) {
        return process.env.UNSLOTH_API_KEY;
    }

    const base = getUnslothBaseUrl();
    const authDir = path.join(os.homedir(), '.unsloth', 'studio', 'auth');
    const cachePath = path.join(authDir, 'agent_api_key.json');

    try {
        if (fs.existsSync(cachePath)) {
            const cache = JSON.parse(fs.readFileSync(cachePath, 'utf8'));
            const entry = cache?.servers?.[base];
            const candidates = [
                ...(Array.isArray(entry?.saved) ? entry.saved : []),
                ...(Array.isArray(entry?.minted) ? entry.minted : []),
                ...(Array.isArray(entry) ? entry : []),
            ].filter((key) => typeof key === 'string' && key.length > 0);
            if (candidates[0]) return candidates[0];
        }
    } catch (error) {
        console.warn('Could not read Unsloth agent API key cache:', error.message);
    }

    try {
        if (fs.existsSync(authDir)) {
            const cliKeyFile = fs.readdirSync(authDir).find((name) => name.startsWith('.cli_api_key_'));
            if (cliKeyFile) {
                const key = fs.readFileSync(path.join(authDir, cliKeyFile), 'utf8').trim();
                if (key) return key;
            }
        }
    } catch (error) {
        console.warn('Could not read Unsloth CLI API key:', error.message);
    }

    return null;
};

const parseLlmBulletLines = (text) => {
    const bullets = String(text || '')
        .split('\n')
        .map((line) => line.trim()
            .replace(/^[-*]\s+/, '')
            .replace(/^\d+[.)]\s+/, '')
            .replace(/^#{1,6}\s*/, '')
            .trim())
        .filter(Boolean)
        .filter((line) => !/^(release notes|summary|changes since|other changes)\b/i.test(line))
        // Issue numbers belong on the section heading only — never repeat in bullets.
        .map((line) => line.replace(/#\d{2,7}\b/g, '').replace(/\s{2,}/g, ' ').trim())
        .filter(Boolean)
        .map((line) => `- ${line}`);
    return bullets.length ? Array.from(new Set(bullets)).slice(0, 5) : null;
};

// Function to call Ollama for a grouped summarization
const callOllama = async (commits, context) => {
    try {
        if (!commits?.length) throw new Error('No commits to summarize.');
        const prompt = RELEASE_NOTES_GROUP_PROMPT(commits, context);

        const payload = {
            model: 'qwen2.5:7b',
            prompt,
            temperature: 0.2,
            stream: false,
            options: { num_predict: 350, temperature: 0.2 },
        };

        const response = await fetch('http://127.0.0.1:11434/api/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(60000),
        });

        if (!response.ok) throw new Error(`Ollama error: ${response.status} - ${await response.text()}`);
        const data = await response.json();
        return parseLlmBulletLines(data.response);
    } catch (error) {
        console.error('Error calling Ollama:', error.message);
        return null;
    }
};

// Function to call Unsloth Studio (OpenAI-compatible) for a grouped summarization
const callUnsloth = async (commits, context) => {
    try {
        if (!commits?.length) throw new Error('No commits to summarize.');

        const apiKey = resolveUnslothApiKey();
        if (!apiKey) {
            throw new Error('No Unsloth API key found (set UNSLOTH_API_KEY or use a remembered local key).');
        }

        const base = getUnslothBaseUrl();
        const headers = {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
        };

        const modelsResponse = await fetch(`${base}/v1/models`, {
            method: 'GET',
            headers,
            signal: AbortSignal.timeout(10000),
        });
        if (!modelsResponse.ok) {
            throw new Error(`Unsloth models error: ${modelsResponse.status} - ${await modelsResponse.text()}`);
        }

        const modelsData = await modelsResponse.json();
        const model = modelsData?.data?.[0]?.id;
        if (!model) {
            throw new Error('Unsloth Studio has no loaded model available for chat completions.');
        }

        const prompt = RELEASE_NOTES_GROUP_PROMPT(commits, context);
        const response = await fetch(`${base}/v1/chat/completions`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                model,
                temperature: 0.2,
                max_tokens: 350,
                messages: [{ role: 'user', content: prompt }],
            }),
            signal: AbortSignal.timeout(60000),
        });

        if (!response.ok) throw new Error(`Unsloth error: ${response.status} - ${await response.text()}`);
        const data = await response.json();
        const content = data?.choices?.[0]?.message?.content;
        return parseLlmBulletLines(content);
    } catch (error) {
        console.error('Error calling Unsloth:', error.message);
        return null;
    }
};

let ollamaAvailability = null;
let unslothAvailability = null;

const ensureOllamaAvailability = async () => {
    if (ollamaAvailability === null) {
        ollamaAvailability = await checkOllamaStatus();
        if (!ollamaAvailability) {
            console.warn('Ollama server is not running or unreachable.');
        }
    }
    return ollamaAvailability;
};

const ensureUnslothAvailability = async () => {
    if (unslothAvailability === null) {
        unslothAvailability = await checkUnslothStatus();
        if (!unslothAvailability) {
            console.warn('Unsloth Studio is not running or unreachable.');
        }
    }
    return unslothAvailability;
};

// Prefer Ollama, then Unsloth, for one issue/other group
const summarizeGroupWithLocalLlm = async (commits, context) => {
    if (await ensureOllamaAvailability()) {
        const bullets = await callOllama(commits, context);
        if (bullets?.length) return { bullets, provider: 'Ollama' };
        console.log(`Ollama did not return a valid summary for ${context}.`);
    }

    if (await ensureUnslothAvailability()) {
        const bullets = await callUnsloth(commits, context);
        if (bullets?.length) return { bullets, provider: 'Unsloth' };
        console.log(`Unsloth did not return a valid summary for ${context}.`);
    }

    return null;
};

const getCommitsSincePreviousTag = (previousTag) => {
    // HEAD^ excludes an in-progress release commit when present; fall back to HEAD.
    const ranges = previousTag
        ? [`${previousTag}..HEAD^`, `${previousTag}..HEAD`]
        : [null];
    const fmt = '%H%x1f%s%x1f%b%x1e';

    for (const range of ranges) {
        try {
            const gitLogCommand = range
                ? `git log ${range} --pretty=format:${JSON.stringify(fmt)}`
                : `git log --pretty=format:${JSON.stringify(fmt)} -n 50`;
            const logOutput = execSync(gitLogCommand).toString().trim();
            if (!logOutput) continue;

            const commits = logOutput.split('\x1e').map((block) => {
                const [sha, subject, ...bodyParts] = block.split('\x1f');
                if (!sha || !subject) return null;
                return {
                    sha: sha.trim(),
                    subject: subject.trim(),
                    body: bodyParts.join('\x1f').trim(),
                };
            }).filter(Boolean).filter((commit) => !isIgnoredReleaseCommit(commit.subject));

            if (commits.length) return commits;
        } catch (error) {
            // HEAD^ can fail when HEAD has no parent in shallow edge cases — try next range.
            if (range?.includes('HEAD^')) continue;
            throw error;
        }
    }

    return [];
};

const getIssueReferences = (commit) => Array.from(new Set(
    (`${commit.subject}\n${commit.body || ''}`
        .match(/#(\d{2,7})|\/issues\/(\d{2,7})/g) || [])
        .map((reference) => reference.match(/\d+/)[0])
));

const stripIssueRefsFromSubject = (subject) => {
    const cleaned = String(subject || '')
        .replace(/https?:\/\/github\.com\/[^\s]+\/issues\/\d+/gi, '')
        .replace(/#\d{2,7}\b/g, '')
        .replace(/^(feat|feature|fix|perf|docs|chore|refactor|ci|build|test)(\([^)]*\))?:\s*/i, '')
        .replace(/^[\s:–—-]+/, '')
        .replace(/\s+/g, ' ')
        .trim();
    if (!cleaned) return '';
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
};

const isToolingOnlyCommit = (subject) =>
    /^(CI|chore|docs|build|test)(\([^)]*\))?:/i.test(String(subject || ''));

const shortIssueTitle = (title) => {
    const words = String(title || '').replace(/[.!?:]+$/g, '').split(/\s+/).filter(Boolean);
    return words.length > 10 ? `${words.slice(0, 10).join(' ')}…` : words.join(' ');
};

const issueTitleCache = new Map();

const getIssueTitle = (issue, commits) => {
    if (!issueTitleCache.has(issue)) {
        let title = '';
        try {
            title = execSync(
                `gh issue view ${JSON.stringify(issue)} --repo ${GH_REPO} --json title --jq .title`,
                { encoding: 'utf8' }
            ).trim();
        } catch {
            // Offline / missing issue — fall back to commit subject.
        }
        issueTitleCache.set(issue, title);
    }

    const title = issueTitleCache.get(issue);
    if (title) return shortIssueTitle(title.replace(/\s+/g, ' ').trim());

    const fallback = commits
        .map((commit) => stripIssueRefsFromSubject(commit.subject))
        .find(Boolean);
    return shortIssueTitle(fallback || 'Related improvements');
};

/** Deterministic fallback when no local LLM is available. */
const summarizeGroupFromCommits = (commits) => {
    const summaries = commits
        .map((commit) => stripIssueRefsFromSubject(commit.subject))
        .filter(Boolean);
    return Array.from(new Set(summaries)).slice(0, 5).map((summary) => `- ${summary}`);
};

const groupCommitsByIssue = (commits) => {
    const issueGroups = new Map();
    const unlinkedCommits = [];

    for (const commit of commits) {
        const issues = getIssueReferences(commit);
        if (!issues.length) {
            unlinkedCommits.push(commit);
            continue;
        }
        for (const issue of issues) {
            if (!issueGroups.has(issue)) issueGroups.set(issue, []);
            issueGroups.get(issue).push(commit);
        }
    }

    return { issueGroups, unlinkedCommits };
};

const summarizeGroupedCommits = async (commits, previousTag) => {
    const { issueGroups, unlinkedCommits } = groupCommitsByIssue(commits);
    const notes = ['## Release Notes'];
    if (previousTag) notes.push(`\nChanges since ${previousTag}.`);

    let usedProvider = null;

    for (const [issue, commitsForIssue] of [...issueGroups.entries()].sort(
        ([left], [right]) => Number(left) - Number(right)
    )) {
        const title = getIssueTitle(issue, commitsForIssue);
        const context = `GitHub issue #${issue}: ${title}`;
        console.log(`Summarizing ${commitsForIssue.length} commit(s) for #${issue}…`);
        const aiResult = await summarizeGroupWithLocalLlm(commitsForIssue, context);
        const bullets = aiResult?.bullets || summarizeGroupFromCommits(commitsForIssue);
        if (aiResult?.provider) usedProvider = aiResult.provider;
        notes.push(`\n### #${issue} - ${title}\n`);
        notes.push(...bullets);
    }

    if (unlinkedCommits.length) {
        const toolingOnly = unlinkedCommits.every((commit) => isToolingOnlyCommit(commit.subject));
        // Skip the empty-feeling "Other changes" heading when there are no issue sections.
        const useOtherHeading = issueGroups.size > 0;
        let bullets;

        if (toolingOnly) {
            // CI/chore/docs: keep faithful commit wording — LLMs tend to invent fluff here.
            console.log(`Using commit-derived summary for ${unlinkedCommits.length} tooling commit(s)…`);
            bullets = summarizeGroupFromCommits(unlinkedCommits);
        } else {
            console.log(`Summarizing ${unlinkedCommits.length} unlinked commit(s)…`);
            const aiResult = await summarizeGroupWithLocalLlm(unlinkedCommits, 'Unlinked changes');
            bullets = aiResult?.bullets || summarizeGroupFromCommits(unlinkedCommits);
            if (aiResult?.provider) usedProvider = aiResult.provider;
        }

        if (useOtherHeading) notes.push('\n### Other changes\n');
        else notes.push('');
        notes.push(...bullets);
    }

    return {
        notes: notes.filter(Boolean).join('\n').trim(),
        provider: usedProvider,
    };
};

// Function to generate release notes with local LLM and fallback
const generateReleaseNotesWithFallback = async (previousTag) => {
    let commits = [];
    try {
        commits = getCommitsSincePreviousTag(previousTag);
        console.log('Commits to summarize:', commits.map((commit) => commit.subject));

        if (commits.length === 0) {
            console.log('No new commits found to summarize.');
            return generateReleaseNotes([], previousTag);
        }

        const { notes, provider } = await summarizeGroupedCommits(commits, previousTag);
        if (provider) {
            console.log(`Release notes successfully generated using ${provider} (grouped by issue).`);
        } else {
            console.log('Release notes generated from commit messages (grouped by issue; no local LLM).');
        }
        return notes;
    } catch (error) {
        console.error('Error generating grouped release notes:', error);
    }

    console.log('Falling back to flat commit-message release notes.');
    return generateReleaseNotes(commits.map((commit) => commit.subject), previousTag);
};

// Function to generate fallback release notes (flat list; used only if grouping fails)
const generateReleaseNotes = (commitMessages, previousTag) => {
    // If there are no commits to list, prefer to point users at the pre-release notes
    // when the previous tag is a pre-release (e.g. -beta.n). This avoids saying
    // "No significant changes" when all changes were already documented on the pre-release.
    if (!commitMessages || commitMessages.length === 0) {
        if (previousTag && /-beta\.\d+$/.test(previousTag)) {
            return `## Release Notes\n\nThis release finalizes pre-release ${previousTag}. All changes were documented in the pre-release notes.\n\nSee: https://github.com/geoidesic/foundryvtt-actor-studio/releases/tag/${previousTag}`;
        }
        return '## Release Notes\n\nNo significant changes in this release.';
    }
    const formattedCommits = commitMessages.map(message => `- ${message}`);
    return `## What’s Changed\n\n${formattedCommits.join('\n')}`;
};

// Function to get the previous tag
const getPreviousTag = () => {
    try {
        return execSync('git describe --tags --abbrev=0').toString().trim();
    } catch (error) {
        console.log('No previous tag found.');
        return null;
    }
};

// Determine target branch
const targetBranch = isSuffixRelease ? releaseSuffix : (isTestRelease ? 'next' : 'main');

if (isDryRun) {
    console.log('\n🔍 DRY RUN MODE - No changes will be made\n');
}

console.log(`🎯 Target branch: ${targetBranch}`);

// --- Branch merging logic ---
try {
    const currentBranch = execSync('git branch --show-current').toString().trim();
    console.log(`📍 Current branch: ${currentBranch}`);
    if (isSuffixRelease) {
        // aura (and other suffix branches): promote stray non-dep commits onto main,
        // then hard-reset the suffix branch to main + one dep-pin commit (no merge spine).
        if (releaseSuffix === 'aura' || targetBranch === 'aura') {
            promoteAuraNonDepCommitsOntoMain({ dryRun: isDryRun });
            rebuildAuraFromMain({ dryRun: isDryRun });
            if (!isDryRun) {
                const ahead = Number(gitOut('git rev-list --count origin/main..aura') || '0');
                if (ahead > 1) {
                    console.error(`❌ aura is ${ahead} commits ahead of main after rebuild (expected 0 or 1).`);
                    process.exit(1);
                }
                console.log(`✅ aura rebuilt (${ahead} commit(s) ahead of main)`);
            }
        } else {
            const branches = execSync('git branch --list').toString().split('\n').map(b => b.trim().replace('* ', ''));
            if (!branches.includes(targetBranch)) {
                console.log(isDryRun ? `🔍 Would create ${targetBranch} branch` : `🔄 Creating ${targetBranch} branch...`);
                if (!isDryRun) execSync(`git checkout -b ${targetBranch}`);
            } else if (currentBranch !== targetBranch) {
                console.log(isDryRun ? `🔍 Would switch to ${targetBranch} branch` : `🔄 Switching to ${targetBranch} branch...`);
                if (!isDryRun) execSync(`git checkout ${targetBranch}`);
            }
            console.log(isDryRun ? `🔍 Would merge latest main into ${targetBranch} branch` : `📥 Merging latest main into ${targetBranch} branch...`);
            if (!isDryRun) {
                try {
                    execSync('git merge main');
                    console.log(`✅ Successfully merged main into ${targetBranch}`);
                } catch {
                    console.error(`❌ Merge conflict detected while merging main into ${targetBranch}. Please resolve conflicts and re-run the release script.`);
                    process.exit(1);
                }
                reinstallDependenciesForBranch(targetBranch);
            }
        }
    } else if (isTestRelease) {
        // For pre/draft releases: ensure next branch exists and has latest main changes
        const branches = execSync('git branch --list').toString().split('\n').map(b => b.trim().replace('* ', ''));
        if (!branches.includes('next')) {
            console.log(isDryRun ? '🔍 Would create next branch' : '🔄 Creating next branch...');
            if (!isDryRun) execSync('git checkout -b next');
        } else if (currentBranch !== 'next') {
            console.log(isDryRun ? '🔍 Would switch to next branch' : '🔄 Switching to next branch...');
            if (!isDryRun) execSync('git checkout next');
        }
        console.log(isDryRun ? '🔍 Would merge latest main into next branch' : '📥 Merging latest main into next branch...');
        if (!isDryRun) {
            try {
                execSync('git merge main');
                console.log('✅ Successfully merged main into next');
            } catch (error) {
                console.error('❌ Merge conflict detected while merging main into next. Please resolve conflicts and re-run the release script.');
                process.exit(1);
            }
        }
    } else {
        // For production releases: use main only. Do NOT auto-merge next.
        if (currentBranch !== 'main') {
            console.log(isDryRun ? '🔍 Would switch to main branch' : '🔄 Switching to main branch...');
            if (!isDryRun) execSync('git checkout main');
        }
        console.log('📍 Production release mode: no automatic merge from next to main');
        // Catch shared work that was accidentally committed only on aura.
        promoteAuraNonDepCommitsOntoMain({ dryRun: isDryRun });
    }
} catch (error) {
    console.error('❌ Error handling git branches:', error.message);
    process.exit(1);
}

// Update package.json (skip for drafts)
const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
const currentVersion = packageJson.version;

if (!isDraft && !isPreRelease && !isFinalize && !isSuffixRelease && !isStableVersion(currentVersion)) {
    console.error(`❌ Normal ${versionType} release requires a stable version (x.y.z). Found: ${currentVersion}`);
    console.error(`Use explicit pre-release actions instead:`);
    console.error(`  node release.js ${versionType} pre`);
    console.error(`  node release.js ${versionType} finalize`);
    process.exit(1);
}

let newVersion;
if (isDraft) {
    newVersion = currentVersion; // Drafts use current version, no increment
    console.log(`🚀 Creating draft release with current version: ${currentVersion} (DRAFT - no version bump)`);
} else if (isSuffixRelease) {
    // aura is main + dep pins; module.json comes from main and drives the suffix tag.
    const moduleJson = JSON.parse(fs.readFileSync(moduleJsonPath, 'utf8'));
    const suffixBaseVersion = moduleJson.version;
    if (!isStableVersion(suffixBaseVersion)) {
        console.error(`❌ Suffix release requires stable module.json version x.y.z. Found: ${suffixBaseVersion}`);
        process.exit(1);
    }
    if (suffixBaseVersion !== currentVersion) {
        console.warn(`⚠️  package.json is ${currentVersion} but module.json is ${suffixBaseVersion} (aura dep-pin commit). Using module.json for suffix tag.`);
    }
    newVersion = `${suffixBaseVersion}-${releaseSuffix}`;
    console.log(`🚀 Creating suffix release tag: ${newVersion} (no semver bump)`);
} else {
    newVersion = incrementVersion(currentVersion, versionType, isPreRelease, isFinalize);
    const releaseTypeLabel = isPreRelease ? ' (PRE-RELEASE)' : isFinalize ? ' (FINALIZED)' : '';
    console.log(`🚀 Releasing ${versionType} version: ${currentVersion} → ${newVersion}${releaseTypeLabel}`);
}

// Always set environment to production for all releases
packageJson.env = 'production';

// Check if the new version tag already exists (only for published releases)
if (!isDraft) {
    const existingLocalTag = tagExists(newVersion);
    const existingRemoteTag = remoteTagExists(newVersion);
    const tagExistsAnywhere = existingLocalTag || existingRemoteTag;

    if (!isDryRun) {
        if (isSuffixRelease) {
            if (tagExistsAnywhere) {
                console.warn(`⚠️  Suffix re-publish: replacing existing tag and GitHub release for ${newVersion}`);
            }
            replaceExistingSuffixRelease(newVersion);
        } else if (tagExistsAnywhere) {
            console.error(`❌ Tag ${newVersion} already exists! Please check your git history.`);
            process.exit(1);
        } else {
            console.log(`✅ Version ${newVersion} is available`);
        }
        
        if (!isSuffixRelease) {
            // Save original versions for potential revert
            const originalPackageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'));
            const originalModuleJson = JSON.parse(fs.readFileSync(moduleJsonPath, 'utf8'));
            
            // Update files and build for published releases only
            packageJson.version = newVersion;
            if (packageJson.debug !== undefined) {
                packageJson.debug = false; // Set debug to false for releases
            }
            fs.writeFileSync(packageJsonPath, JSON.stringify(packageJson, null, 4));

            // Update module.json
            const moduleJson = JSON.parse(fs.readFileSync(moduleJsonPath, 'utf8'));
            moduleJson.version = newVersion;
            // Release channel manifest strategy:
            // - stable/finalized releases must point at "latest" so update checks move forward
            // - pre-releases stay on the "next" channel
            moduleJson.manifest = isPreRelease ? NEXT_MANIFEST_URL : STABLE_MANIFEST_URL;
            if (moduleJson.download) {
                moduleJson.download = moduleJson.download.replace(/\/releases\/download\/[^/]+\//, `/releases/download/${newVersion}/`);
            }
            fs.writeFileSync(moduleJsonPath, JSON.stringify(moduleJson, null, 4));
            console.log(`📦 module.json manifest channel set to: ${moduleJson.manifest}`);

            try {
                // Build after version update so the new version is included in the build
                console.log('🔨 Building project...');
                execSync('npm run build', { stdio: 'inherit' });

                // Ensure dist/style.css exists so Foundry's installer won't reject the package
                // If Vite produced a hashed CSS file, copy it to dist/style.css. If no CSS was emitted, abort the release
                try {
                    const distDir = path.join(__dirname, 'dist');
                    if (!fs.existsSync(distDir)) {
                        throw new Error('dist directory not found after build. Run `npm run build` and verify output.');
                    }

                    const cssFiles = fs.readdirSync(distDir).filter(f => f.endsWith('.css'));
                    if (cssFiles.length === 0) {
                        throw new Error('Build produced no CSS files. Aborting release to avoid shipping a package without styles. Check your Vite/SASS setup and run `npm run build` locally to reproduce.');
                    }

                    // Copy the first found CSS file to dist/style.css if needed
                    if (!cssFiles.includes('style.css')) {
                        const src = path.join(distDir, cssFiles[0]);
                        const dest = path.join(distDir, 'style.css');
                        fs.copyFileSync(src, dest);
                        console.log(`✅ Copied ${cssFiles[0]} → dist/style.css for Foundry compatibility`);
                    } else {
                        console.log('✅ dist/style.css already exists');
                    }
                } catch (err) {
                    console.error('❌ CSS check failed:', err.message);
                    // Revert version changes before exiting
                    fs.writeFileSync(packageJsonPath, JSON.stringify(originalPackageJson, null, 4));
                    fs.writeFileSync(moduleJsonPath, JSON.stringify(originalModuleJson, null, 4));
                    console.log('Reverted version changes due to CSS check failure.');
                    process.exit(1);
                }

                // Commit changes
                console.log('💾 Staging files for commit...');
                // Force-add built dist files (dist is usually gitignored) so the release zip will include them
                try {
                    execSync('git add -f dist/style.css');
                    console.log('✅ Force-added dist/style.css to the commit');
                } catch (addErr) {
                    console.warn('⚠️  Could not force-add dist/style.css (it may not exist):', addErr.message);
                }

                execSync('git add .');
                execSync(`git commit -m "chore: build and bump version to ${newVersion}"`);
            } catch (error) {
                console.error('❌ Build or commit failed:', error.message);
                // Revert version changes
                fs.writeFileSync(packageJsonPath, JSON.stringify(originalPackageJson, null, 4));
                fs.writeFileSync(moduleJsonPath, JSON.stringify(originalModuleJson, null, 4));
                console.log('Reverted version changes due to error.');
                process.exit(1);
            }
        } else {
            console.log('✅ Suffix release mode - skipping package/module updates, build, and commit');
        }
    } else {
        // Dry run mode - just show what would happen
        const dryRunManifest = isPreRelease ? NEXT_MANIFEST_URL : STABLE_MANIFEST_URL;
        if (isSuffixRelease) {
            if (tagExistsAnywhere) {
                console.log(`🔍 Suffix re-publish: would replace existing tag and GitHub release for ${newVersion}`);
            }
            replaceExistingSuffixRelease(newVersion, true);
        } else if (tagExistsAnywhere) {
            console.log(`🔍 Tag ${newVersion} exists — would abort`);
        } else {
            console.log(`🔍 Would check if tag ${newVersion} exists`);
        }
        if (isSuffixRelease) {
            console.log('🔍 Would skip package.json/module.json changes');
            console.log('🔍 Would skip build and commit');
        } else {
            console.log(`🔍 Would update package.json version to ${newVersion}`);
            console.log(`🔍 Would update module.json version to ${newVersion}`);
            console.log(`🔍 Would set module.json manifest to ${dryRunManifest}`);
        }
    }
} else {
    console.log(`✅ Draft release - no file changes or build needed`);
}

// Generate release notes *before* creating the tag
console.log('📝 Generating release notes...');
const previousTag = getPreviousTag();
const releaseNotes = await generateReleaseNotesWithFallback(previousTag);

// Normalize characters to improve Open Graph preview rendering (avoid HTML entity escapes)
const normalizeForOpenGraph = (text) => {
    try {
        return text ? text.replace(/'/g, '’') : text;
    } catch (e) {
        return text;
    }
};
const ogSafeReleaseNotes = normalizeForOpenGraph(releaseNotes);

const useForceTag = isSuffixRelease;

// Create tag (skip for drafts)
if (!isDraft) {
    const tagCreateCmd = useForceTag ? `git tag -f ${newVersion}` : `git tag ${newVersion}`;
    console.log(isDryRun ? `🔍 Would create tag ${newVersion}${useForceTag ? ' (force)' : ''}` : '🏷️  Creating tag...');
    if (!isDryRun) execSync(tagCreateCmd);
} else {
    console.log('🏷️  Skipping tag creation for draft release...');
}

// Push changes and tag (only for published releases)
if (!isDraft) {
    if (isDryRun) {
        console.log(`🔍 Would push to ${targetBranch} branch`);
        console.log(`🔍 Would push tag ${newVersion}${useForceTag ? ' (--force)' : ''}`);
    } else {
        console.log(`⬆️  Pushing to ${targetBranch} branch...`);
        // aura rebuild already force-pushed; use --force-with-lease for suffix branches in case of races.
        if (isSuffixRelease && targetBranch === 'aura') {
            execSync('git push --force-with-lease origin aura');
        } else {
            execSync(`git push origin ${targetBranch}`);
        }
        const tagPushCmd = useForceTag
            ? `git push origin refs/tags/${newVersion}:refs/tags/${newVersion} --force`
            : `git push origin refs/tags/${newVersion}:refs/tags/${newVersion}`;
        execSync(tagPushCmd);
        console.log(`📌 Pushed tag ${newVersion}${useForceTag ? ' (force)' : ''}`);
    }
} else {
    console.log('📌 No git changes to push for draft release');
}

// Write release notes outside the repo so a failed run cannot dirty git status
const releaseNotesPath = path.join(os.tmpdir(), `gas-release-notes-${process.pid}.md`);
fs.writeFileSync(releaseNotesPath, ogSafeReleaseNotes);

const cleanupReleaseNotes = () => {
    try {
        fs.unlinkSync(releaseNotesPath);
    } catch {
        // ignore missing temp file
    }
};

// Create GitHub release
const releaseTypeText = isDraft ? ' (draft)' : (isPreRelease || isSuffixRelease) ? ' (pre-release)' : '';
if (isDryRun) {
    console.log(`🔍 Would create GitHub release${releaseTypeText}`);
    console.log(`🔍 Command: gh release create ${newVersion} --repo ${GH_REPO} --title "Version ${newVersion}"${isDraft ? ' --draft' : ''}${(isPreRelease || isSuffixRelease) ? ' --prerelease' : ''}${isSuffixRelease ? ' --latest=false' : ''}`);
    cleanupReleaseNotes();
} else {
    console.log(`📦 Creating GitHub release${releaseTypeText}...`);
    try {
        let ghCommand = `gh release create ${newVersion} --repo ${GH_REPO} --title "Version ${newVersion}" --notes-file ${JSON.stringify(releaseNotesPath)}`;
        if (isDraft) {
            ghCommand += ' --draft';
        }
        if (isPreRelease || isSuffixRelease) {
            ghCommand += ' --prerelease';
        }
        if (isSuffixRelease) {
            ghCommand += ' --latest=false';
        }
        execSync(ghCommand);
        
        const releaseTypeMsg = isDraft ? 'draft' : (isPreRelease || isSuffixRelease) ? 'pre-release' : 'release';
        console.log(`✅ GitHub ${releaseTypeMsg} created for ${newVersion}`);
    } catch (error) {
        cleanupReleaseNotes();
        console.error('❌ Error creating GitHub release:', error.message);
        console.log('You may need to install GitHub CLI (gh) or authenticate it.');
        console.log('To install: https://cli.github.com/');
        process.exit(1);
    }
    cleanupReleaseNotes();
}

if (isSuffixRelease) {
    if (isDryRun) {
        console.log('🔍 Would switch back to main and reinstall dependencies');
    } else {
        console.log('🔄 Restoring local main branch dependency state...');
        execSync('git checkout main');
        reinstallDependenciesForBranch('main');
    }
}

const actionText = isDraft ? 'drafted' : (isPreRelease || isSuffixRelease) ? 'pre-released' : 'released';
if (isDryRun) {
    console.log(`\n🔍 DRY RUN COMPLETE`);
    console.log(`\n📊 Summary of what would happen:`);
    console.log(`   Branch: ${targetBranch}`);
    console.log(`   Version: ${currentVersion} → ${newVersion}`);
    console.log(`   Type: ${isDraft ? 'Draft' : (isPreRelease || isSuffixRelease) ? 'Pre-release' : 'Release'}${isForce ? ' (force overwrite)' : ''}`);
    console.log(`\n📄 Release notes would be:\n${ogSafeReleaseNotes}`);
    console.log(`\n💡 Run without --dry-run to execute the release`);
} else {
    console.log(`🎉 Successfully ${actionText} version ${newVersion} on ${targetBranch} branch`);
    console.log(`📄 Release notes:\n${ogSafeReleaseNotes}`);
    console.log(`🔗 View release: https://github.com/geoidesic/foundryvtt-actor-studio/releases/tag/${newVersion}`);
}

if (isDraft && !isDryRun) {
    console.log(`📝 Note: This is a DRAFT RELEASE (tentative).`);
    console.log(`❌ GitHub Actions will NOT run - no install files generated.`);
    console.log(`🔒 No version bump, no commits, no tags - purely tentative.`);
    console.log(`🔄 Publish the draft to trigger Actions and generate install files.`);
} else if (isSuffixRelease && !isDryRun) {
    console.log(`📝 Note: This is a SUFFIX PRE-RELEASE on '${targetBranch}'.`);
    if (targetBranch === 'aura') {
        console.log(`✅ aura was hard-reset onto main with a single dependency-pin commit (force-pushed).`);
    } else {
        console.log(`✅ Branch was updated from main and dependencies were reinstalled on both '${targetBranch}' and 'main'.`);
    }
    console.log(`🔒 No semver/file bump was performed; release is marked pre-release and not latest.`);
    console.log(`🔄 Existing tag/release were replaced if present; GitHub Actions will rebuild artifacts.`);
} else if (isPreRelease && !isDryRun) {
    console.log(`📝 Note: This is a PRE-RELEASE on the '${targetBranch}' branch.`);
    console.log(`✅ GitHub Actions WILL run and update the next branch manifest!`);
    console.log(`🔄 When ready, merge '${targetBranch}' to 'main' and create a full release.`);
} else if (!isDryRun) {
    console.log(`🚀 Production release created on 'main' branch. GitHub Actions will run!`);
}