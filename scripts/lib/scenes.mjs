/**
 * Scene taxonomy and a deterministic keyword scorer.
 *
 * The official API does not expose a "scene" field, so scenes are inferred
 * from the Chinese overview, the title, the photo style and the genre. Every
 * LUT gets at least one scene; ambiguous or short descriptions fall back to
 * "daily". `scripts/scenes.overrides.json` is the manual escape hatch.
 */

export const SCENES = [
  {
    id: 'portrait',
    name: '人像 / 肤色',
    en: 'Portrait',
    description: '肤色自然、人物突出，适合肖像、自拍与生活人像。',
    keywords: ['人像', '肤色', '肖像', '人物', '自拍', '肤质', 'portrait', 'skin tone', 'skin', 'model'],
    priority: 1,
  },
  {
    id: 'street',
    name: '街头 / 纪实',
    en: 'Street',
    description: '扫街、抓拍、城市日常，强调现场感与故事性。',
    keywords: ['街拍', '街头', '扫街', '纪实', '人文', '抓拍', 'street', 'documentary', 'candid'],
    priority: 2,
  },
  {
    id: 'landscape',
    name: '风景 / 自然',
    en: 'Landscape',
    description: '山川、森林、草原与自然风光，层次和色彩并重。',
    keywords: ['风景', '自然', '山脉', '山川', '森林', '草原', '湖泊', '银河', '星空', '风光', 'landscape', 'nature', 'mountain', 'forest', 'lake'],
    priority: 3,
  },
  {
    id: 'seascape',
    name: '海边 / 海岸',
    en: 'Seascape',
    description: '海岸、沙滩、海浪与水下，偏青蓝的清爽色调。',
    keywords: ['海边', '海岸', '海洋', '沙滩', '海浪', '冲浪', '潜水', '岛屿', '水下', 'seascape', 'ocean', 'beach', 'coast', 'surf', 'underwater'],
    priority: 4,
  },
  {
    id: 'sunset',
    name: '日落 / 黄金时刻',
    en: 'Golden hour',
    description: '日出日落、朝霞晚霞，暖金与青橘的高光。',
    keywords: ['日落', '夕阳', '黄昏', '日出', '朝霞', '晚霞', '黄金时刻', '金色时刻', 'sunset', 'sunrise', 'golden hour', 'dusk', 'dawn'],
    priority: 5,
  },
  {
    id: 'night',
    name: '夜景 / 城市灯光',
    en: 'Night',
    description: '夜色、霓虹、城市灯光与暗光环境。',
    keywords: ['夜景', '夜晚', '夜色', '夜间', '霓虹', '城市灯光', '灯光', 'night', 'neon', 'city lights', 'low light'],
    priority: 6,
  },
  {
    id: 'snow',
    name: '雪景 / 冬日',
    en: 'Snow',
    description: '雪地、冬日、冷冽空气与干净的高光。',
    keywords: ['雪景', '雪地', '冰雪', '冬日', '冬天', '滑雪', 'snow', 'winter', 'ice'],
    priority: 7,
  },
  {
    id: 'food',
    name: '美食 / 静物',
    en: 'Food & still life',
    description: '餐桌、咖啡、甜品与静物，强调质感和温度。',
    keywords: ['美食', '食物', '料理', '餐桌', '探店', '咖啡', '甜品', '静物', 'food', 'coffee', 'dish', 'still life'],
    priority: 8,
  },
  {
    id: 'indoor',
    name: '室内 / 弱光',
    en: 'Indoor',
    description: '室内、家居、弱光与混合光源下的人造光氛围。',
    keywords: ['室内', '弱光', '暗光', '家居', '房间', '灯光下', 'indoor', 'low light', 'interior'],
    priority: 9,
  },
  {
    id: 'travel',
    name: '旅行 / 户外',
    en: 'Travel',
    description: '旅行、露营、徒步与户外记录，通用性强的色彩。',
    keywords: ['旅行', '旅游', '旅途', '户外', '露营', '徒步', '自驾', '冒险', 'travel', 'camping', 'hiking', 'outdoor', 'adventure'],
    priority: 10,
  },
  {
    id: 'wedding',
    name: '婚礼 / 活动',
    en: 'Wedding & events',
    description: '婚礼、宴会、庆典与活动现场，柔和肤色和仪式感。',
    keywords: ['婚礼', '婚纱', '订婚', '宴会', '活动', '庆典', 'wedding', 'event', 'ceremony'],
    priority: 11,
  },
  {
    id: 'cinema',
    name: '电影 / 视频',
    en: 'Cinema & video',
    description: '电影感、叙事、V-Log 与视频调色，适合短片和 MV。',
    keywords: ['电影', '叙事', '电影感', '电影氛围', '大片', '广告', '音乐录影', '视频', 'vlog', 'v-log', '调色', '素材', 'cinematic', 'film look', 'narrative', 'footage'],
    priority: 12,
  },
  {
    id: 'mono',
    name: '黑白 / 单色',
    en: 'Monochrome',
    description: '黑白、单色与高反差灰阶，强调光影和结构。',
    keywords: ['黑白', '单色', '灰阶', 'monochrome', 'black and white', 'b&w'],
    priority: 13,
  },
  {
    id: 'retro',
    name: '复古 / 胶片',
    en: 'Retro & film',
    description: '胶片、复古、怀旧与年代感，柔和的褪色和颗粒。',
    keywords: ['复古', '胶片', '老式', '怀旧', '上世纪', '年代感', '褪色', 'vintage', 'retro', 'analog', 'nostalgia'],
    priority: 14,
  },
  {
    id: 'stage',
    name: '舞台 / 音乐',
    en: 'Stage & music',
    description: '演出、音乐节、演唱会与舞台灯光，强烈的色彩和对比。',
    keywords: ['舞台', '音乐节', '演唱会', '演出', '现场', '灯光秀', 'stage', 'concert', 'festival', 'live music'],
    priority: 15,
  },
  {
    id: 'architecture',
    name: '建筑 / 城市',
    en: 'Architecture',
    description: '建筑、街景、几何与都市线条，干净的结构和色调。',
    keywords: ['建筑', '城市', '街景', '水泥', '几何', '桥梁', '都市', 'architecture', 'urban', 'city', 'building', 'geometry'],
    priority: 16,
  },
  {
    id: 'flowers',
    name: '花卉 / 植物',
    en: 'Flowers',
    description: '花卉、植物、花园与春日，柔和的粉绿和自然光。',
    keywords: ['花卉', '花朵', '植物', '花园', '草地', '春日', '樱花', 'flower', 'plant', 'garden', 'blossom', 'spring'],
    priority: 17,
  },
  {
    id: 'daily',
    name: '日常 / 通用',
    en: 'Everyday',
    description: '日常记录、随手拍与通用场景，不挑题材。',
    keywords: ['日常', '生活', '随手', '通用', '记录', 'daily', 'everyday', 'lifestyle', 'snapshot'],
    priority: 18,
  },
];

export const SCENE_BY_ID = new Map(SCENES.map((scene) => [scene.id, scene]));

const STYLE_SCENES = {
  PORT: ['portrait'],
  LAND: ['landscape'],
  LMONO: ['mono'],
  LMONOD: ['mono'],
  LEICAMONO: ['mono'],
  CNED2: ['cinema'],
  CNEV2: ['cinema'],
  '709L': ['cinema'],
  FLAT: ['cinema'],
};

function normalize(value) {
  return String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function countKeyword(text, keyword) {
  if (!text || !keyword) return 0;
  if (/[\u3400-\u9fff]/.test(keyword)) {
    let count = 0;
    let index = 0;
    for (;;) {
      const found = text.indexOf(keyword, index);
      if (found < 0) break;
      count += 1;
      index = found + keyword.length;
    }
    return count;
  }
  const re = new RegExp(`(^|[^a-z0-9])${escapeRegex(keyword)}([^a-z0-9]|$)`, 'gi');
  return (text.match(re) || []).length;
}

/**
 * Score and assign up to five scenes.
 * @param {{title?: string, overview?: string, style?: string, genre?: string}} lut
 * @returns {string[]}
 */
export function assignScenes(lut) {
  const title = normalize(lut.title);
  const overview = normalize(lut.overview);
  const style = String(lut.style || '').toUpperCase();
  const scores = new Map();

  for (const scene of SCENES) {
    let score = 0;
    for (const keyword of scene.keywords) {
      const inTitle = countKeyword(title, keyword);
      const inOverview = countKeyword(overview, keyword);
      score += inTitle * 3 + Math.min(inOverview, 3);
    }
    if (STYLE_SCENES[style]?.includes(scene.id)) score += 5;
    if (score > 0) scores.set(scene.id, score);
  }

  // V-Log footage is video work even when the copy avoids the word "电影".
  if (style === 'VLOG' && /视频|电影|v-?log|素材|调色|vlog|footage/.test(`${title} ${overview}`)) {
    scores.set('cinema', (scores.get('cinema') || 0) + 2);
  }

  if (scores.size === 0) {
    scores.set('daily', 1);
  }

  return [...scores.entries()]
    .sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return (SCENE_BY_ID.get(a[0])?.priority || 99) - (SCENE_BY_ID.get(b[0])?.priority || 99);
    })
    .slice(0, 5)
    .map(([id]) => id);
}

export function applyOverride(ids, override) {
  if (!Array.isArray(override) || override.length === 0) return ids;
  const valid = override.filter((id) => SCENE_BY_ID.has(id));
  return valid.length ? [...new Set(valid)].slice(0, 6) : ids;
}