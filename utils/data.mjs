import crypto from 'crypto';
import fs from 'fs';

export function isValidSkillName(name) {
  return typeof name === 'string' && /^[a-zA-Z0-9_-]+$/.test(name);
}

export function readJsonFile(filePath) {
  try {
    let content = fs.readFileSync(filePath, 'utf8');
    if (content.charCodeAt(0) === 0xFEFF) {
      content = content.slice(1);
    }
    return JSON.parse(content);
  } catch (error) {
    throw new Error(`Failed to parse JSON file at ${filePath}: ${error.message}`);
  }
}

export function getSkillCategory(skillName, originalCategory) {
  if (originalCategory && originalCategory !== 'Others' && originalCategory !== 'Others (未分類)') {
    return originalCategory;
  }

  const categories = {
    '前端 (Frontend)': ['react', 'angular', 'vue', 'frontend', 'ui', 'ux', 'tailwind', 'css', 'html', 'javascript', 'typescript', 'nextjs', 'flutter', 'ios', 'mobile'],
    '後端 (Backend)': ['backend', 'api', 'django', 'fastapi', 'nodejs', 'python', 'java', 'go', 'ruby', 'php', 'csharp', 'elixir', 'rust', 'c', 'cpp', 'scala', 'julia', 'haskell'],
    '資料庫 & 資料工程 (Data & DB)': ['database', 'sql', 'postgresql', 'dbt', 'data', 'spark'],
    'DevOps & 雲端 (DevOps & Cloud)': ['devops', 'cloud', 'aws', 'k8s', 'kubernetes', 'docker', 'terraform', 'cicd', 'github', 'gitlab', 'observability', 'grafana', 'prometheus', 'helm', 'istio'],
    '測試 & QA (Testing)': ['test', 'e2e', 'playwright', 'cypress', 'qa', 'tdd', 'bdd'],
    '資安 (Security)': ['security', 'auth', 'threat', 'sast', 'compliance', 'gdpr', 'audit', 'malware', 'forensics', 'incident'],
    'AI & 機器學習 (AI & ML)': ['ai', 'ml', 'gemini', 'claude', 'langchain', 'llm', 'vector', 'rag', 'prompt'],
    '架構設計 (Architecture)': ['architect', 'c4', 'system', 'microservices', 'saga', 'cqrs', 'event-sourcing', 'design'],
    'SEO & 行銷 (SEO & Marketing)': ['seo', 'market', 'startup', 'sales', 'content', 'brand'],
    '核心管理 (Core & Management)': ['conductor', 'skill', 'context', 'debugger', 'error', 'git', 'doc', 'agile', 'scrum', 'team', 'business']
  };

  for (const [category, keywords] of Object.entries(categories)) {
    if (keywords.some(keyword => skillName.toLowerCase().includes(keyword))) {
      return category;
    }
  }
  return '未分類 (Others)';
}

export function hashObject(value) {
  return crypto.createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
