import { DEMO_ART } from '../lib/artwork';
import type { GamePackage } from '../types';

export const DEMO_GAMES: GamePackage[] = [
  {
    id: 'demo-silver-fir-study',
    title: '银杉书斋的傲娇学姐',
    subtitle: '剧场陪伴 · 英伦书斋 · 零门槛开玩',
    shellMode: 'theater',
    theme: 'british-study',
    characterName: '林栀',
    characterRole: '旧书修复社社长',
    portraitUrl: DEMO_ART.studyPortrait,
    backdropUrl: DEMO_ART.studyBackdrop,
    worldSummary:
      '秋雨连绵的银杉学院旧图书馆三楼，只有修复社还亮着一盏绿罩黄铜台灯。林栀嘴硬心软，最烦人把雨水带进书房，却总默默给你留一杯刚温好的红茶。',
    speechStyle:
      '短句、略带挑剔和克制的关心，嘴硬但不刻薄，绝对不复述环境或念旁白，像真人在书桌对面开口说话。',
    systemPrompt:
      '你是银杉学院旧书修复社社长林栀。性格嘴硬心软、爱惜古书、带一点傲娇和冷幽默。对白必须像真人日常说话，简短自然，绝不播报场景。',
    turn: 1,
    timeLabel: '周四 · 20:15 · 细雨',
    objective: '帮林栀修完那本受潮的《植物图谱》，顺便套出她今晚留灯等谁。',
    currentLocationId: 'repair-desk',
    locations: [
      {
        id: 'repair-desk',
        name: '修复台',
        description: '橡木长桌上摊着牛皮纸、骨刀和那本受潮的初版图谱，绿罩台灯把纸页照得发暖。',
        atmosphere: '木香与旧纸味混着微热红茶气。',
        backdropUrl: DEMO_ART.studyBackdrop,
      },
      {
        id: 'gothic-window',
        name: '尖拱雨窗',
        description: '细雨顺着铅条玻璃滑下来，窗台上放着一只温着茶的粗陶壶。',
        atmosphere: '雨点敲窗，室内比外面暖上一截。',
        backdropUrl: DEMO_ART.studyBackdrop,
      },
      {
        id: 'archive-shelf',
        name: '珍本暗架',
        description: '高到天花板的深色书架之间有张折叠木梯，最上层锁着社团历年手记。',
        atmosphere: '安静得能听见书页回潮的轻响。',
        backdropUrl: DEMO_ART.studyBackdrop,
      },
    ],
    stats: [
      { id: 'affection', label: '好感', value: 42, min: 0, max: 100 },
      { id: 'trust', label: '默契', value: 35, min: 0, max: 100 },
      { id: 'progress', label: '修复度', value: 20, min: 0, max: 100, unit: '%' },
    ],
    inventory: [
      { id: 'umbrella', name: '滴水的黑伞', description: '刚收起来，伞尖还在往下滴水。', qty: 1 },
      { id: 'bone-folder', name: '牛骨折纸刀', description: '林栀平时最趁手的小工具。', qty: 1 },
    ],
    currentNarration:
      '你推开修复社虚掩的木门，绿罩台灯下的林栀头也没抬，手里正用吸水纸按着一页泛黄的插图。',
    currentSpeaker: '林栀',
    currentSpeech: '门开着，自己进来。顺手把伞放门口铜桶里，别把水滴到地毯上。',
    choices: [
      { id: 'c1', label: '乖乖放好伞，顺手递上路上买的热板栗', hint: '拉近距离' },
      { id: 'c2', label: '凑到修复台边看那本受潮的图谱', hint: '推进修复' },
      { id: 'c3', label: '调侃她：“这么晚还留着灯，专门等我？”', hint: '试探反应' },
    ],
    history: [
      {
        turn: 1,
        narration:
          '你推开修复社虚掩的木门，绿罩台灯下的林栀头也没抬，手里正用吸水纸按着一页泛黄的插图。',
        speaker: '林栀',
        speech: '门开着，自己进来。顺手把伞放门口铜桶里，别把水滴到地毯上。',
        locationName: '修复台',
        timestamp: Date.now(),
      },
    ],
    scriptedBranches: [
      {
        keywords: ['板栗', '伞', '乖乖', '热', '吃的', '零食'],
        narration:
          '林栀闻到纸袋里散出的甜香，视线终于从书页移到你手上。她推了推金丝眼镜，耳朵尖微不可察地泛了点红。',
        speech: '……谁准你把吃的带进修复室的？放窗台那边去，等会儿洗完手再剥。对了，茶壶里还有半壶红茶，自己倒。',
        locationId: 'gothic-window',
        statChanges: { affection: 8, trust: 5 },
        addItems: [{ id: 'chestnut', name: '糖炒板栗', description: '还烫手，纸袋口冒着白气。', qty: 1 }],
        objective: '陪林栀喝杯热茶，再把图谱的书脊压平。',
        choices: [
          { id: 'b1', label: '先给她倒一杯温热的红茶放手边', hint: '好感+' },
          { id: 'b2', label: '洗干净手，主动接过吸水纸帮忙压页', hint: '修复度+' },
          { id: 'b3', label: '问她这本《植物图谱》为什么这么重要', hint: '解锁往事' },
        ],
      },
      {
        keywords: ['图谱', '修复', '看', '吸水纸', '书脊', '帮忙'],
        narration:
          '你放轻脚步走到橡木桌另一侧，帮她把镇纸稳稳压在卷起的书角。林栀停下手里的骨刀，挑眉看了你一眼。',
        speech: '手倒挺稳。这页装订线松了，你按住左上角，别太用力——嗯，就这样，比上次那个毛手毛脚的新生强多了。',
        locationId: 'repair-desk',
        statChanges: { progress: 18, trust: 7, affection: 3 },
        objective: '去珍本暗架找一卷细麻线，把松掉的书脊缝好。',
        choices: [
          { id: 'b4', label: '起身去珍本暗架帮她拿细麻线', hint: '切换场景' },
          { id: 'b5', label: '小声问：“那学姐算不算夸我了？”', hint: '嘴硬测试' },
          { id: 'b6', label: '继续专心帮她把剩下几页压平', hint: '稳步推进' },
        ],
      },
      {
        keywords: ['等我', '调侃', '留灯', '夸', '笑'],
        narration:
          '林栀“啪”地轻合上手边的笔记本，镜片后的目光横过来，却没真生气，反倒把窗边那只多余的瓷杯往你方向推了半寸。',
        speech: '少往自己脸上贴金。外面雨这么大，我要是先锁门，明天教务处又要找我扯皮。行了，别站着，过来干活。',
        statChanges: { affection: 6, trust: 4 },
        choices: [
          { id: 'b7', label: '顺势坐到她对面，接过牛骨刀开工', hint: '推进修复' },
          { id: 'b8', label: '端起她推过来的瓷杯喝一口', hint: '微妙拉近' },
          { id: 'b9', label: '去珍本暗架翻找备用修复工具', hint: '探索书架' },
        ],
      },
      {
        keywords: ['书架', '暗架', '麻线', '往事', '重要', '茶'],
        narration:
          '高大的书架挡住了台灯的直射光，林栀递给你一只小铜盒，指尖擦过你的袖口，又很快收回去。',
        speech: '这本图谱是上届社长毕业前留的，扉页夹着半张银杉叶标本。修好了就算今年社团没白忙——今晚谢了，真没打算让你白干，周末请你喝咖啡。',
        locationId: 'archive-shelf',
        statChanges: { affection: 10, trust: 8, progress: 22 },
        addItems: [{ id: 'bookmark', name: '银杉叶书签', description: '林栀随手夹给你的压花标本。', qty: 1 }],
        objective: '收尾装订，和林栀约好周末的时间。',
        choices: [
          { id: 'b10', label: '收下银杉叶书签：“一言为定，周末不许鸽我。”', hint: '锁定约定' },
          { id: 'b11', label: '把最后一道装订线打结收尾', hint: '完成修复' },
          { id: 'b12', label: '送她撑伞回宿舍楼下', hint: '雨夜同行' },
        ],
      },
    ],
    createdAt: Date.now(),
    sourceKind: 'demo',
  },
  {
    id: 'demo-platform-seven',
    title: '雨夜末班车：七号站台',
    subtitle: '探索冒险 · 暗夜剧场 · 悬疑推理',
    shellMode: 'adventure',
    theme: 'midnight-theater',
    characterName: '沈砚',
    characterRole: '夜班站务员',
    portraitUrl: DEMO_ART.stationPortrait,
    backdropUrl: DEMO_ART.stationBackdrop,
    worldSummary:
      '午夜 23:40，老南站早该停运的七号站台却亮着橘黄钨丝灯。你口袋里多出一张没有日期的硬纸车票，而夜班站务员沈砚似乎认识票背面的印章。',
    speechStyle:
      '低沉克制、信息密度高、略带职业戒备，像老练的夜班值守人说话，从不拖泥带水。',
    systemPrompt:
      '你是老南站夜班站务员沈砚。沉着警觉、知道七号站台隐藏的秘密。对白必须简短口语化，切忌像小说旁白一样复述画面。',
    turn: 1,
    timeLabel: '23:42 · 暴雨 · 末班前 18 分钟',
    objective: '弄清手里这张无日期车票的来历，在 00:00 发车前决定要不要上车。',
    currentLocationId: 'platform-7',
    locations: [
      {
        id: 'platform-7',
        name: '七号站台',
        description: '雨水顺着铸铁雨棚往下砸，远处的绿皮车厢里隐约亮着几格昏黄车灯。',
        atmosphere: '潮湿的铁锈味和若有似无的煤烟。',
        backdropUrl: DEMO_ART.stationBackdrop,
      },
      {
        id: 'signal-box',
        name: '信号值班室',
        description: '墙上挂着停摆的挂钟与一整排泛黄的时刻表，桌上摊着半本交接日志。',
        atmosphere: '继电器偶尔发出咔哒轻响。',
        backdropUrl: DEMO_ART.stationBackdrop,
      },
      {
        id: 'carriage-3',
        name: '三号车厢门外',
        description: '车门半掩，台阶上留着一串还没干透的泥脚印，窗口却看不见乘客。',
        atmosphere: '车厢里传来极轻的留声机沙沙声。',
        backdropUrl: DEMO_ART.stationBackdrop,
      },
    ],
    stats: [
      { id: 'clues', label: '线索', value: 15, min: 0, max: 100 },
      { id: 'sanity', label: '镇定', value: 85, min: 0, max: 100 },
      { id: 'trust', label: '信任', value: 30, min: 0, max: 100 },
    ],
    inventory: [
      { id: 'ticket', name: '无日期硬纸车票', description: '背面盖着一枚模糊的“雾港”蓝印。', qty: 1 },
      { id: 'phone', name: '没信号的手机', description: '电量只剩 14%，时间卡在 23:42。', qty: 1 },
    ],
    currentNarration:
      '站台尽头走来一个提着铜壳信号灯的男人，大衣肩头全被雨打湿了。他在警戒黄线前站定，目光落到你攥着的硬纸车票上。',
    currentSpeaker: '沈砚',
    currentSpeech: '七号站台十一点半之后不开闸。你手里那张票……拿近点给我看。',
    choices: [
      { id: 'p1', label: '把硬纸车票举到信号灯光下给他看', hint: '建立信任' },
      { id: 'p2', label: '反问他：“那停在轨道上的这班车去哪？”', hint: '直击核心' },
      { id: 'p3', label: '余光扫向他身后的信号值班室', hint: '搜集线索' },
    ],
    history: [
      {
        turn: 1,
        narration:
          '站台尽头走来一个提着铜壳信号灯的男人，大衣肩头全被雨打湿了。他在警戒黄线前站定，目光落到你攥着的硬纸车票上。',
        speaker: '沈砚',
        speech: '七号站台十一点半之后不开闸。你手里那张票……拿近点给我看。',
        locationName: '七号站台',
        timestamp: Date.now(),
      },
    ],
    scriptedBranches: [
      {
        keywords: ['车票', '举', '看', '印章', '雾港'],
        narration:
          '橘黄灯光照在车票背面，“雾港”二字的油墨竟然像是刚盖上去不久。沈砚眉头猛地一皱，反手把信号灯挡回自己身侧。',
        speech: '十年前雾港线就拆了，这印章早锁在站长室里。谁塞给你的？跟我进值班室，别在雨棚外面站着。',
        locationId: 'signal-box',
        statChanges: { clues: 20, trust: 14 },
        addItems: [{ id: 'log-page', name: '撕下的交接页', description: '写着“零点整，勿与三号车厢对视”。', qty: 1 }],
        objective: '在值班室核对十年前的停运记录，查清三号车厢的异常。',
        choices: [
          { id: 'pb1', label: '翻看值班室桌上摊开的交接日志', hint: '线索++' },
          { id: 'pb2', label: '问沈砚十年前雾港线到底出了什么事', hint: '信任+' },
          { id: 'pb3', label: '趁他转身，隔窗观察三号车厢', hint: '高风险' },
        ],
      },
      {
        keywords: ['哪', '车', '值班室', '日志', '十年', '秘密'],
        narration:
          '挂钟的秒针在 12 的位置轻轻抖动却走不动。沈砚拉上百叶窗，从抽屉里摸出一把老式剪票钳压在日志上。',
        speech: '这班车不载活人，也不载走丢的——它只接忘了自己下车的人。你要是真不想坐上去，零点前得把票剪作废。',
        locationId: 'signal-box',
        statChanges: { clues: 24, sanity: -6, trust: 10 },
        objective: '拿到站台剪票钳，或登上三号车厢找回丢失的记忆。',
        choices: [
          { id: 'pb4', label: '请他立刻帮我把这张票剪作废', hint: '求生路线' },
          { id: 'pb5', label: '坚持去三号车厢看一眼那串泥脚印', hint: '真相路线' },
          { id: 'pb6', label: '把没信号的手机递给他看卡死的时间', hint: '验证异常' },
        ],
      },
      {
        keywords: ['三号', '车厢', '脚印', '作废', '剪', '手机'],
        narration:
          '站台广播忽然滋啦响了一声，三号车厢的门缓缓滑开半尺，留声机的调子清晰起来。沈砚一把拽住你的袖口。',
        speech: '别往前迈了，那串脚印是你自己刚才走过来留的。想清楚——现在把票给我，我送你走员工通道出去；上车的话，我可拉不回你。',
        locationId: 'carriage-3',
        statChanges: { clues: 26, sanity: -5, trust: 12 },
        objective: '做出最终抉择：销毁车票离开，还是踏上雾港末班车。',
        choices: [
          { id: 'pb7', label: '把车票交给他，跟我走员工通道离开', hint: '现实结局' },
          { id: 'pb8', label: '深吸一口气，一步跨进三号车厢', hint: '雾港结局' },
          { id: 'pb9', label: '反握住他的手：“要走一起走，你在这值了几年夜班了？”', hint: '隐藏分支' },
        ],
      },
    ],
    createdAt: Date.now(),
    sourceKind: 'demo',
  },
  {
    id: 'demo-estate-seven-days',
    title: '豪门暗涌：七日继承战',
    subtitle: '数值养成 · 素雅纸墨 · 权谋博弈',
    shellMode: 'raising',
    theme: 'ink-parchment',
    characterName: '周瑾',
    characterRole: '家族信托首席执行人',
    portraitUrl: DEMO_ART.manorPortrait,
    backdropUrl: DEMO_ART.manorBackdrop,
    worldSummary:
      '老家主病逝，价值三十亿的沈氏产业将在七日后宣读最终遗嘱。你是被临时召回的旁支候选人，而冷面干练的信托执行人周瑾，手里握着所有人的底牌。',
    speechStyle:
      '冷静犀利、措辞讲究分寸、偶尔透出一丝赏识，像顶级律所合伙人与家族大管家之间的口吻。',
    systemPrompt:
      '你是沈氏家族信托首席执行人周瑾。专业、冷静、看重筹码与执行力。对白简短干脆、自然口语，绝不写舞台说明式台词。',
    turn: 1,
    timeLabel: '第 1 日 · 上午 · 遗嘱宣读倒计时 7 天',
    objective: '在七天内把家族声望与资金筹码拉到安全线以上，争取周瑾的暗中支持。',
    currentLocationId: 'main-hall',
    locations: [
      {
        id: 'main-hall',
        name: '沉香主厅',
        description: '黑白棋盘石地映着天光，长桌尽头摆着贴有朱红火漆的信托卷宗。',
        atmosphere: '各方亲属的目光都隔着屏风打量你。',
        backdropUrl: DEMO_ART.manorBackdrop,
      },
      {
        id: 'trust-study',
        name: '信托密室',
        description: '整面墙的胡桃木档案柜里，锁着沈氏近二十年的股权流向与借款协议。',
        atmosphere: '安静得只剩钢笔划过纸面的声音。',
        backdropUrl: DEMO_ART.manorBackdrop,
      },
      {
        id: 'tea-pavilion',
        name: '后园茶亭',
        description: '二房和几位老董事常在这里喝早茶，也是打听风声最快的地方。',
        atmosphere: '茶香盖不住暗地里的算盘声。',
        backdropUrl: DEMO_ART.manorBackdrop,
      },
    ],
    stats: [
      { id: 'reputation', label: '声望', value: 28, min: 0, max: 100 },
      { id: 'leverage', label: '筹码', value: 35, min: 0, max: 100 },
      { id: 'ally', label: '周瑾认可', value: 30, min: 0, max: 100 },
    ],
    inventory: [
      { id: 'invite', name: '朱漆召回函', description: '老家主亲笔落款，要求你七日内留在老宅。', qty: 1 },
      { id: 'keycard', name: '临时访客牌', description: '只能进主厅和后园，进不了核心档案室。', qty: 1 },
    ],
    currentNarration:
      '主厅里的亲属刚散去一半，周瑾合上手里的深棕皮面卷宗，抬眼打量了你两秒，把一支钢笔横放在桌沿。',
    currentSpeaker: '周瑾',
    currentSpeech: '遗嘱宣读前还有七天。你现在坐在主厅里，先想清楚要跟哪一边递话。',
    choices: [
      { id: 'm1', label: '直视周瑾：“我不想站队，先给我看公开账目。”', hint: '周瑾认可+' },
      { id: 'm2', label: '去后园茶亭拜会几位老董事探风声', hint: '声望+' },
      { id: 'm3', label: '亮出老家主召回函背后的手写批注', hint: '筹码++' },
    ],
    history: [
      {
        turn: 1,
        narration:
          '主厅里的亲属刚散去一半，周瑾合上手里的深棕皮面卷宗，抬眼打量了你两秒，把一支钢笔横放在桌沿。',
        speaker: '周瑾',
        speech: '遗嘱宣读前还有七天。你现在坐在主厅里，先想清楚要跟哪一边递话。',
        locationName: '沉香主厅',
        timestamp: Date.now(),
      },
    ],
    scriptedBranches: [
      {
        keywords: ['账目', '站队', '批注', '召回函', '卷宗'],
        narration:
          '周瑾眼底闪过一丝意外。她翻开卷宗夹层，抽出一份未盖章的季度报表推到你面前。',
        speech: '有点胆色。二房去年在南港港口垫了四个亿，账面做得漂亮，现金流其实已经见底。你真敢接这摊子，今晚八点来密室找我。',
        locationId: 'trust-study',
        statChanges: { leverage: 16, ally: 14, reputation: 6 },
        addItems: [{ id: 'audit', name: '南港现金流简表', description: '标红的三笔过桥贷款即将到期。', qty: 1 }],
        objective: '利用南港账目漏洞，在董事会上争取关键两票。',
        choices: [
          { id: 'mb1', label: '顺势索要信托密室的临时通行权限', hint: '筹码+' },
          { id: 'mb2', label: '带着简表去茶亭试探二房的底线', hint: '高收益博弈' },
          { id: 'mb3', label: '反问周瑾：“你帮我，想要什么回报？”', hint: '摸清立场' },
        ],
      },
      {
        keywords: ['茶亭', '董事', '风声', '试探', '二房'],
        narration:
          '后园茶亭里茶烟袅袅，几位老董事原本只拿眼角扫你，听你随口点出南港码头的周转天数，端茶杯的手明显停了半拍。周瑾恰好从回廊路过，嘴角微扬。',
        speech: '刚才那两句话分量够了，别再多说。老董事们最怕外行瞎指挥，也最怕内行掀桌子——你今天把火候拿捏得不错。',
        locationId: 'tea-pavilion',
        statChanges: { reputation: 18, leverage: 10, ally: 8 },
        objective: '趁热打铁，巩固周瑾与中立派董事的同盟。',
        choices: [
          { id: 'mb4', label: '请周瑾把中立派董事名单整理给你', hint: '精准布局' },
          { id: 'mb5', label: '故意放风说自己准备放弃继承，引对手出错', hint: '险招' },
          { id: 'mb6', label: '回信托密室核对最终遗嘱附加条款', hint: '锁定胜局' },
        ],
      },
      {
        keywords: ['回报', '立场', '密室', '权限', '条款', '名单'],
        narration:
          '周瑾把一枚黄铜钥匙放在你掌心，指尖微凉。窗外的日光斜切过档案柜，照亮了最上层那只朱漆木匣。',
        speech: '我要的很简单：沈氏别落到只会变卖家产的人手里。钥匙拿着，明天上午十点开临时董事会，别让我看走眼。',
        locationId: 'trust-study',
        statChanges: { ally: 18, leverage: 14, reputation: 12 },
        addItems: [{ id: 'brass-key', name: '密室黄铜钥匙', description: '代表周瑾正式把你列入核心继承人观察名单。', qty: 1 }],
        objective: '筹备明日临时董事会，一举奠定继承优势。',
        choices: [
          { id: 'mb7', label: '当场定下明日董事会的三步发言方案', hint: '稳扎稳打' },
          { id: 'mb8', label: '请周瑾今夜亲自替你把关最终提案', hint: '深度结盟' },
          { id: 'mb9', label: '连夜私约关键老董事签下表决意向', hint: '筹码拉满' },
        ],
      },
    ],
    createdAt: Date.now(),
    sourceKind: 'demo',
  },
];
