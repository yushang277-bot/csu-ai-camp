/* ================================================================
   script.js — 中南大学"知行计划"AI短片创作平台 V3.0
   新增：视图路由 / 用户认证 / 教师后台 / 公开展示 / 云端同步
   保留：全部编辑器功能 / 分屏预览 / 文件上传 / 模板渲染
   ================================================================ */

// ==================== 全局状态 ====================
var currentGroup = 'xinghuo';
var currentMode = 'edit';
var splitView = false;
var allData = {};
var videoBlobURLs = {};
var autoSaveTimer = null;
var currentView = 'landing';
var loginRole = 'student'; // 'student' | 'teacher'
var GROUP_NAMES = { xinghuo:'星火先锋组', zhichuang:'智创先锋组', guangying:'光影先锋组', weilai:'未来先锋组' };
var GROUP_ICONS = { xinghuo:'🔥', zhichuang:'💡', guangying:'✨', weilai:'🚀' };
var MEMBER_ROLES = ['小导演','小美工1','小美工2','小后期1','小后期2'];
var MEMBER_ICONS = ['🎬','🎨','🖼️','🎥','✂️'];
var MEMBER_DUTIES = [
  '负责故事设计 / 文生文Prompt设计 / 整体作品把控',
  '负责人物视觉设计 / AI图片生成',
  '负责校园场景设计 / 图片优化',
  '负责AI视频生成 / 动作设计',
  '负责视频剪辑 / 作品包装'
];
var SHOT_NAMES = ['镜头一：进入校园','镜头二：校园生活','镜头三：课堂时光','镜头四：青春梦想'];

// ==================== V3.0 视图路由 ====================
function navigateTo(view, role) {
  // 隐藏所有视图
  var views = document.querySelectorAll('.app-view');
  for (var i = 0; i < views.length; i++) { views[i].classList.remove('active'); }
  // 显示目标视图
  var target = document.getElementById('view-' + view);
  if (target) { target.classList.add('active'); currentView = view; }

  // 视图切换逻辑
  if (view === 'landing') {
    updateLandingModeBadge();
  } else if (view === 'login') {
    if (role) { loginRole = role; updateLoginUI(); }
  } else if (view === 'workspace') {
    initWorkspace();
  } else if (view === 'admin') {
    refreshAdminDashboard();
  } else if (view === 'exhibition') {
    refreshExhibition();
  }

  // 滚动到顶部
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// 更新首页模式标记
function updateLandingModeBadge() {
  var badge = document.getElementById('landing-mode-badge');
  if (badge) {
    badge.textContent = APP_CONFIG.isCloudReady() ? '☁️ 云端同步模式' : '💻 本地存储模式';
  }
}

// ==================== V3.0 登录逻辑 ====================
function updateLoginUI() {
  var icon = document.getElementById('login-icon');
  var title = document.getElementById('login-title');
  var subtitle = document.getElementById('login-subtitle');
  var switchLink = document.getElementById('login-switch-role');
  var accountInput = document.getElementById('login-account');

  if (loginRole === 'student') {
    if (icon) icon.textContent = '🎬';
    if (title) title.textContent = '学生登录';
    if (subtitle) subtitle.textContent = '请输入小组账号和密码';
    if (switchLink) switchLink.textContent = '切换为教师登录';
    if (accountInput) accountInput.placeholder = '输入小组账号（如 xinghuo）';
  } else {
    if (icon) icon.textContent = '📋';
    if (title) title.textContent = '教师登录';
    if (subtitle) subtitle.textContent = '请输入教师账号和密码';
    if (switchLink) switchLink.textContent = '切换为学生登录';
    if (accountInput) accountInput.placeholder = '输入教师账号';
  }
  // 清空
  var errEl = document.getElementById('login-error');
  if (errEl) errEl.style.display = 'none';
  var pwdEl = document.getElementById('login-password');
  if (pwdEl) pwdEl.value = '';
}

function switchLoginRole() {
  loginRole = (loginRole === 'student') ? 'teacher' : 'student';
  updateLoginUI();
}

async function handleLogin(event) {
  event.preventDefault();
  var account = document.getElementById('login-account').value.trim();
  var password = document.getElementById('login-password').value;
  var errEl = document.getElementById('login-error');
  var btn = document.getElementById('login-submit-btn');

  if (!account || !password) {
    if (errEl) { errEl.textContent = '请输入账号和密码'; errEl.style.display = 'block'; }
    return;
  }

  if (btn) { btn.disabled = true; btn.textContent = '登录中...'; }

  var result = await DB.auth.login(account, password);

  if (result.ok) {
    // 保存用户信息
    DB.auth.setCurrentUser(result.user);
    if (errEl) errEl.style.display = 'none';

    // 根据角色跳转
    if (result.user.role === 'teacher') {
      navigateTo('admin');
    } else {
      // 学生只能看自己的组
      if (result.user.groupId) {
        currentGroup = result.user.groupId;
      }
      navigateTo('workspace');
    }
  } else {
    if (errEl) { errEl.textContent = result.error || '登录失败'; errEl.style.display = 'block'; }
  }

  if (btn) { btn.disabled = false; btn.textContent = '登 录'; }
}

// ==================== V3.0 登出 ====================
async function handleLogout() {
  await DB.auth.logout();
  currentGroup = 'xinghuo';
  currentMode = 'edit';
  navigateTo('landing');
  showToast('👋 已退出登录');
}

// ==================== V3.2 修改密码 ====================
function showChangePasswordDialog() {
  var overlay = document.getElementById('passwordOverlay');
  if (overlay) { overlay.classList.add('active'); }
  // 清空表单
  var oldEl = document.getElementById('pwd-old'); if (oldEl) oldEl.value = '';
  var newEl = document.getElementById('pwd-new'); if (newEl) newEl.value = '';
  var confirmEl = document.getElementById('pwd-confirm'); if (confirmEl) confirmEl.value = '';
  var errEl = document.getElementById('pwd-error'); if (errEl) errEl.style.display = 'none';
}

function closePasswordDialog() {
  var overlay = document.getElementById('passwordOverlay');
  if (overlay) overlay.classList.remove('active');
}

async function handleChangePassword(event) {
  event.preventDefault();
  var user = DB.auth.getCurrentUser();
  if (!user) return;

  var oldPwd = document.getElementById('pwd-old').value;
  var newPwd = document.getElementById('pwd-new').value;
  var confirmPwd = document.getElementById('pwd-confirm').value;
  var errEl = document.getElementById('pwd-error');
  var btn = document.getElementById('pwd-submit-btn');

  if (!oldPwd || !newPwd || !confirmPwd) {
    if (errEl) { errEl.textContent = '请填写所有字段'; errEl.style.display = 'block'; }
    return;
  }
  if (newPwd !== confirmPwd) {
    if (errEl) { errEl.textContent = '两次输入的新密码不一致'; errEl.style.display = 'block'; }
    return;
  }
  if (newPwd.length < 3) {
    if (errEl) { errEl.textContent = '新密码至少3位'; errEl.style.display = 'block'; }
    return;
  }

  if (btn) { btn.disabled = true; btn.textContent = '修改中...'; }

  var account = user.account;
  var result = await DB.auth.changePassword(account, oldPwd, newPwd);

  if (result.ok) {
    closePasswordDialog();
    showToast('✅ 密码修改成功！请牢记新密码。');
  } else {
    if (errEl) { errEl.textContent = result.error || '修改失败'; errEl.style.display = 'block'; }
  }

  if (btn) { btn.disabled = false; btn.textContent = '确认修改'; }
}

// ==================== V3.0 工作台初始化 ====================
function initWorkspace() {
  var user = DB.auth.getCurrentUser();
  if (!user) { navigateTo('login', 'student'); return; }

  // 显示用户信息
  var infoEl = document.getElementById('workspace-user-info');
  if (infoEl) { infoEl.textContent = user.groupName || user.account; }

  // 学生只能看到自己的组，教师可看全部
  if (user.role === 'student' && user.groupId) {
    currentGroup = user.groupId;
    // 隐藏其他组导航
    updateGroupNavForStudent(user.groupId);
  } else if (user.role === 'teacher') {
    // 教师显示全部导航
    updateGroupNavForStudent(null);
  }

  // 初始化数据
  initAllData();
  renderAllGroups();
  initParticleBackground();
  initScrollReveal();
  startAutoSave();

  // 默认进入编辑模式
  document.body.classList.remove('show-mode');
  toggleModeBtns(true);

  // 切换到正确的组
  switchGroup(currentGroup);
}

// 根据角色限制小组导航
function updateGroupNavForStudent(groupId) {
  var btns = document.querySelectorAll('.group-nav-btn');
  for (var i = 0; i < btns.length; i++) {
    var btnGroup = btns[i].getAttribute('data-group');
    if (groupId && btnGroup !== groupId) {
      btns[i].style.display = 'none';
    } else {
      btns[i].style.display = '';
    }
  }
}

// ==================== 默认数据（保留） ====================
function createDefaultData(groupName) {
  return {
    groupName: groupName, workName: '', theme: '《向往的大学校园》',
    members: MEMBER_ROLES.map(function(r,i){ return {role:r,name:'',duty:MEMBER_DUTIES[i]}; }),
    creativeOrigin: { initialIdea:'', storySummary:'', textPrompt:'' },
    visualCreation: SHOT_NAMES.map(function(n){ return {name:n,imageData:'',description:'',creativeIdea:'',prompt:''}; }),
    dynamicGeneration: [
      {name:'镜头一视频',videoData:'',videoThumbnail:'',prompt:'',actionDesign:'',cameraDesign:'',creationNote:''},
      {name:'镜头二视频',videoData:'',videoThumbnail:'',prompt:'',actionDesign:'',cameraDesign:'',creationNote:''},
      {name:'镜头三视频',videoData:'',videoThumbnail:'',prompt:'',actionDesign:'',cameraDesign:'',creationNote:''},
      {name:'镜头四视频',videoData:'',videoThumbnail:'',prompt:'',actionDesign:'',cameraDesign:'',creationNote:''}
    ],
    finalWork: { videoData:'',videoThumbnail:'',workName:'',workSummary:'',teamSummary:'' },
    reflections: MEMBER_ROLES.map(function(r){ return {role:r,name:'',harvest:'',aiAbility:'',futureUse:''}; })
  };
}

// ==================== V3.0 数据初始化（通过DB层） ====================
function initAllData() {
  // 先用本地默认数据填充
  var gids = ['xinghuo','zhichuang','guangying','weilai'];
  allData = {};
  for (var i = 0; i < gids.length; i++) {
    allData[gids[i]] = createDefaultData(GROUP_NAMES[gids[i]]);
  }
  // 尝试加载本地存储数据
  var saved = localStorage.getItem('csu-ai-works-data');
  if (saved) {
    try {
      var parsed = JSON.parse(saved);
      for (var k in parsed) {
        if (parsed.hasOwnProperty(k) && allData[k]) {
          allData[k] = parsed[k];
        }
      }
    } catch(e) {}
  }
}

// V3.0云端同步：从DB层读取数据并合并
async function syncFromCloud() {
  if (!DB.isCloud()) return;
  var user = DB.auth.getCurrentUser();
  if (!user) return;
  // 加载当前组数据
  if (user.role === 'student' && user.groupId) {
    var cloudData = await DB.data.getGroupData(user.groupId);
    if (cloudData && Object.keys(cloudData).length > 0) {
      // 合并到allData
      for (var key in cloudData) {
        if (cloudData.hasOwnProperty(key) && allData[user.groupId]) {
          allData[user.groupId][key] = cloudData[key];
        }
      }
      populateGroup(user.groupId);
    }
  }
}

// ==================== 模板渲染（保留——所有小组结构在此定义） ====================
function renderGroupHTML(gid, gname, gicon) {
  var h = '';
  h += '<div class="group-header">';
  h += '<h2 class="group-name-display" id="'+gid+'-group-name-display">'+gname+'</h2>';
  h += '<div class="group-work-info">';
  h += '<p><span class="info-label">作品名称：</span>';
  h += '<span class="edit-field"><input type="text" class="text-input" id="'+gid+'-work-name" placeholder="请输入AI短片名称" style="max-width:400px;text-align:center;"></span>';
  h += '<span class="show-field" id="'+gid+'-work-name-display">暂未命名</span></p>';
  h += '<p><span class="info-label">主题：</span>';
  h += '<span class="show-field" id="'+gid+'-theme-display">《向往的大学校园》</span>';
  h += '<span class="edit-field"><input type="text" class="text-input" id="'+gid+'-theme" value="《向往的大学校园》" style="max-width:300px;text-align:center;"></span></p>';
  h += '</div></div>';

  // 团队
  h += '<h3 class="section-subtitle">🎬 创作团队</h3><div class="team-cards">';
  for (var m=0; m<5; m++) {
    h += '<div class="member-card"><div class="member-avatar"><div class="avatar-placeholder">'+MEMBER_ICONS[m]+'</div></div><div class="member-info">';
    h += '<h4 class="member-role" id="'+gid+'-member-role-'+m+'-display">'+MEMBER_ROLES[m]+'</h4>';
    h += '<div class="edit-field"><input type="text" class="text-input" id="'+gid+'-member-name-'+m+'" placeholder="填写姓名" style="text-align:center;margin-bottom:5px;"><input type="text" class="text-input" id="'+gid+'-member-duty-'+m+'" value="'+MEMBER_DUTIES[m]+'" style="font-size:0.78rem;"></div>';
    h += '<div class="show-field"><p class="member-name-display" id="'+gid+'-member-name-'+m+'-display">待填写</p><p class="member-duty" id="'+gid+'-member-duty-'+m+'-display">'+MEMBER_DUTIES[m]+'</p></div>';
    h += '</div></div>';
  }
  h += '</div>';

  // 01 创意起点
  h += '<div class="content-plate"><div class="plate-header"><span class="plate-num">01</span><h3 class="plate-title">创意起点</h3><p class="plate-subtitle">从一个想法开始</p></div><div class="plate-body">';
  h += _module('💭 最初想法', gid+'-creative-idea', gid+'-creative-idea-display', '填写团队最初创作想法');
  h += _module('📖 故事简介（100-200字）', gid+'-creative-story', gid+'-creative-story-display', '填写故事简介');
  h += _promptModule('🤖 完整文生文Prompt', gid+'-creative-prompt', gid+'-creative-prompt-display', '填写豆包文生文提示词', gid, 'creative', 0);
  h += '</div></div>';

  // 02 视觉创造
  h += '<div class="content-plate"><div class="plate-header"><span class="plate-num">02</span><h3 class="plate-title">视觉创造</h3><p class="plate-subtitle">让故事拥有自己的画面</p></div><div class="plate-body"><div class="image-grid">';
  for (var s=0; s<4; s++) {
    h += '<div class="image-card" onclick="openLightbox(\''+gid+'\','+s+')"><div class="image-frame">';
    h += '<img id="'+gid+'-visual-img-'+s+'" src="" alt="'+SHOT_NAMES[s]+'" style="display:none;">';
    h += '<div class="image-placeholder" id="'+gid+'-visual-placeholder-'+s+'"><span class="placeholder-icon">🖼️</span><span class="placeholder-text">暂无素材</span></div>';
    h += '</div><div class="image-info"><h5 class="image-name">🎞️ '+SHOT_NAMES[s]+'</h5>';
    h += '<div class="edit-field" style="margin-bottom:8px;" onclick="event.stopPropagation();"><div class="file-input-wrapper">';
    h += '<label class="file-input-label" for="'+gid+'-visual-file-'+s+'">📁 上传图片</label>';
    h += '<input type="file" class="file-input-hidden" id="'+gid+'-visual-file-'+s+'" accept="image/jpeg,image/png" onchange="handleImageUpload(this,\''+gid+'\','+s+')">';
    h += '<span class="file-name" id="'+gid+'-visual-filename-'+s+'"></span></div></div>';
    h += '<div class="image-desc"><span class="info-label">图片简介：</span><span class="edit-field"><textarea class="textarea-input" id="'+gid+'-visual-desc-'+s+'" placeholder="描述图片作用" rows="2"></textarea></span><span class="show-field" id="'+gid+'-visual-desc-'+s+'-display">暂无简介</span></div>';
    h += '<div class="image-creative"><span class="info-label">创意思路：</span><span class="edit-field"><textarea class="textarea-input" id="'+gid+'-visual-idea-'+s+'" placeholder="AI生成设计思路" rows="2"></textarea></span><span class="show-field" id="'+gid+'-visual-idea-'+s+'-display">暂无创意思路</span></div>';
    h += '<div class="edit-field" style="margin-top:6px;"><textarea class="textarea-input" id="'+gid+'-visual-prompt-'+s+'" placeholder="填写图片生成Prompt" rows="2"></textarea></div>';
    h += '<div class="show-field" style="margin-top:6px;"><div class="code-block-wrapper small"><button class="copy-btn" onclick="event.stopPropagation();copyPrompt(\''+gid+'\',\'visual\','+s+')">📋 复制</button><pre class="code-block"><code id="'+gid+'-visual-prompt-'+s+'-display">暂无Prompt</code></pre></div></div>';
    h += '</div></div>';
  }
  h += '</div></div></div>';

  // 03 动态生成
  h += '<div class="content-plate"><div class="plate-header"><span class="plate-num">03</span><h3 class="plate-title">动态生成</h3><p class="plate-subtitle">让画面真正动起来</p></div><div class="plate-body"><div class="video-grid">';
  for (var v=0; v<4; v++) {
    h += '<div class="video-card"><div class="video-frame"><video id="'+gid+'-dynamic-video-'+v+'" controls style="display:none;"></video><div class="video-placeholder" id="'+gid+'-dynamic-vplaceholder-'+v+'"><span class="placeholder-icon">🎬</span><span class="placeholder-text">暂无素材</span></div></div><div class="video-info"><h5 class="video-name">🎥 镜头'+(v+1)+'视频</h5>';
    h += '<div class="edit-field" style="margin-bottom:8px;"><div class="file-input-wrapper"><label class="file-input-label" for="'+gid+'-dynamic-file-'+v+'">📁 上传视频</label><input type="file" class="file-input-hidden" id="'+gid+'-dynamic-file-'+v+'" accept="video/mp4" onchange="handleDynamicVideoUpload(this,\''+gid+'\','+v+')"><span class="file-name" id="'+gid+'-dynamic-vfilename-'+v+'"></span></div></div>';
    h += _vd(gid+'-dynamic-prompt-'+v,gid+'-dynamic-prompt-'+v+'-display','视频Prompt','豆包图生视频提示词');
    h += _vd(gid+'-dynamic-action-'+v,gid+'-dynamic-action-'+v+'-display','动作设计','人物动作设计');
    h += _vd(gid+'-dynamic-camera-'+v,gid+'-dynamic-camera-'+v+'-display','镜头设计','镜头运动设计');
    h += _vd(gid+'-dynamic-note-'+v,gid+'-dynamic-note-'+v+'-display','创作说明','AI创作理念');
    h += '</div></div>';
  }
  h += '</div></div></div>';

  // 04 最终作品
  h += '<div class="content-plate final-work-plate"><div class="plate-header"><span class="plate-num">04</span><h3 class="plate-title">最终作品</h3></div><div class="plate-body">';
  h += '<div class="final-video-frame"><video id="'+gid+'-final-video" controls style="display:none;" class="final-video"></video><div class="video-placeholder" id="'+gid+'-final-vplaceholder"><span class="placeholder-icon">🎬</span><span class="placeholder-text">暂无素材</span></div></div>';
  h += '<div class="edit-field" style="text-align:center;margin-bottom:18px;"><div class="file-input-wrapper" style="justify-content:center;"><label class="file-input-label" for="'+gid+'-final-file">📁 上传最终视频</label><input type="file" class="file-input-hidden" id="'+gid+'-final-file" accept="video/mp4" onchange="handleFinalVideoUpload(this,\''+gid+'\')"><span class="file-name" id="'+gid+'-final-vfilename"></span></div></div>';
  h += '<div class="final-work-info">';
  h += '<div><span class="info-label">作品名称：</span><span class="edit-field"><input type="text" class="text-input" id="'+gid+'-final-name" placeholder="填写作品名称"></span><span class="show-field" id="'+gid+'-final-name-display">暂未命名</span></div>';
  h += '<div><span class="info-label">作品简介：</span><span class="edit-field"><textarea class="textarea-input" id="'+gid+'-final-summary" placeholder="描述故事内容" rows="3"></textarea></span><span class="show-field" id="'+gid+'-final-summary-display">暂无简介</span></div>';
  h += '<div><span class="info-label">团队总结：</span><span class="edit-field"><textarea class="textarea-input" id="'+gid+'-final-team" placeholder="团队总结" rows="3"></textarea></span><span class="show-field" id="'+gid+'-final-team-display">暂无</span></div>';
  h += '</div><div class="production-flow"><h4 class="flow-subtitle">🎯 制作流程</h4><div class="prod-flow-steps"><div class="prod-step"><span class="prod-step-icon">📝</span><span class="prod-step-label">文生文</span></div><span class="prod-arrow">↓</span><div class="prod-step"><span class="prod-step-icon">🎨</span><span class="prod-step-label">文生图</span></div><span class="prod-arrow">↓</span><div class="prod-step"><span class="prod-step-icon">🎬</span><span class="prod-step-label">图生视频</span></div><span class="prod-arrow">↓</span><div class="prod-step"><span class="prod-step-icon">🏆</span><span class="prod-step-label">最终成片</span></div></div></div></div></div>';

  // 感悟
  h += '<div class="reflection-section"><h3 class="section-subtitle">💬 成员创作感悟</h3><div class="reflection-cards">';
  for (var r=0; r<5; r++) {
    h += '<div class="reflection-card"><div class="reflection-header"><span class="reflection-role">'+MEMBER_ICONS[r]+' '+MEMBER_ROLES[r]+'</span><span class="reflection-name-display show-field" id="'+gid+'-reflection-name-'+r+'-display">待填写</span><span class="edit-field"><input type="text" class="text-input" id="'+gid+'-reflection-name-'+r+'" placeholder="姓名" style="width:110px;"></span></div><div class="reflection-body">';
    h += _ri('我的收获',gid+'-reflection-harvest-'+r,gid+'-reflection-harvest-'+r+'-display','收获');
    h += _ri('我认为AI最重要的能力',gid+'-reflection-ai-'+r,gid+'-reflection-ai-'+r+'-display','认识');
    h += _ri('未来我希望如何使用AI',gid+'-reflection-future-'+r,gid+'-reflection-future-'+r+'-display','愿景');
    h += '</div></div>';
  }
  h += '</div></div>';
  return h;
}

// 辅助函数（简写）
function _module(title, inputId, displayId, ph) {
  return '<div class="content-module"><h4 class="module-title">'+title+'</h4><div class="edit-field"><textarea class="textarea-input tall" id="'+inputId+'" placeholder="'+ph+'"></textarea></div><div class="show-field"><div class="display-box" id="'+displayId+'">暂无内容</div></div></div>';
}
function _promptModule(title, inputId, displayId, ph, gid, type, idx) {
  return '<div class="content-module"><h4 class="module-title">'+title+'</h4><div class="edit-field"><textarea class="textarea-input tall" id="'+inputId+'" placeholder="'+ph+'"></textarea></div><div class="show-field"><div class="code-block-wrapper"><button class="copy-btn" onclick="copyPrompt(\''+gid+'\',\''+type+'\','+idx+')">📋 复制</button><pre class="code-block"><code id="'+displayId+'">暂无Prompt</code></pre></div></div></div>';
}
function _vd(inputId, displayId, label, ph) {
  return '<div class="video-detail"><span class="info-label">'+label+'：</span><span class="edit-field"><textarea class="textarea-input" id="'+inputId+'" placeholder="'+ph+'" rows="2"></textarea></span><span class="show-field" id="'+displayId+'">暂无</span></div>';
}
function _ri(label, inputId, displayId, ph) {
  return '<div class="reflection-item"><strong>'+label+'：</strong><span class="edit-field"><textarea class="textarea-input" id="'+inputId+'" placeholder="'+ph+'" rows="2"></textarea></span><span class="show-field" id="'+displayId+'">暂无内容</span></div>';
}

// ==================== 渲染所有小组 ====================
function renderAllGroups() {
  var container = document.getElementById('groups-container');
  if (!container) return;
  var gids = ['xinghuo','zhichuang','guangying','weilai'];
  var html = '';
  for (var i=0; i<gids.length; i++) {
    var gid = gids[i];
    var cls = (gid === currentGroup) ? 'group-section active' : 'group-section';
    html += '<section id="'+gid+'" class="'+cls+'"><div class="split-edit-col">';
    html += renderGroupHTML(gid, GROUP_NAMES[gid], GROUP_ICONS[gid]);
    html += '</div><div class="split-preview-col" id="'+gid+'-preview-panel" style="display:none;">';
    html += '<div class="preview-label">👁️ 实时预览 —— '+GROUP_NAMES[gid]+'</div>';
    html += '<div id="'+gid+'-preview-content"></div></div></section>';
  }
  container.innerHTML = html;
  bindPreviewEvents();
}

// ==================== 数据存取（V3.0：通过DB层） ====================
function collectCurrentGroupData() {
  var gid = currentGroup, d = allData[gid];
  if (!d) return;
  d.workName = gv(gid+'-work-name'); d.theme = gv(gid+'-theme') || '《向往的大学校园》';
  for (var m=0; m<5; m++) { d.members[m].name = gv(gid+'-member-name-'+m); d.members[m].duty = gv(gid+'-member-duty-'+m) || MEMBER_DUTIES[m]; }
  d.creativeOrigin.initialIdea = gv(gid+'-creative-idea'); d.creativeOrigin.storySummary = gv(gid+'-creative-story'); d.creativeOrigin.textPrompt = gv(gid+'-creative-prompt');
  for (var v=0; v<4; v++) { d.visualCreation[v].description = gv(gid+'-visual-desc-'+v); d.visualCreation[v].creativeIdea = gv(gid+'-visual-idea-'+v); d.visualCreation[v].prompt = gv(gid+'-visual-prompt-'+v); }
  for (var g=0; g<4; g++) { d.dynamicGeneration[g].prompt = gv(gid+'-dynamic-prompt-'+g); d.dynamicGeneration[g].actionDesign = gv(gid+'-dynamic-action-'+g); d.dynamicGeneration[g].cameraDesign = gv(gid+'-dynamic-camera-'+g); d.dynamicGeneration[g].creationNote = gv(gid+'-dynamic-note-'+g); }
  d.finalWork.workName = gv(gid+'-final-name'); d.finalWork.workSummary = gv(gid+'-final-summary'); d.finalWork.teamSummary = gv(gid+'-final-team');
  for (var r=0; r<5; r++) { d.reflections[r].name = gv(gid+'-reflection-name-'+r); d.reflections[r].harvest = gv(gid+'-reflection-harvest-'+r); d.reflections[r].aiAbility = gv(gid+'-reflection-ai-'+r); d.reflections[r].futureUse = gv(gid+'-reflection-future-'+r); }
}
function gv(id){var el=document.getElementById(id);return el?el.value:'';}
function sv(id,val){var el=document.getElementById(id);if(el)el.value=val||'';}
function sh(id,html){var el=document.getElementById(id);if(el)el.innerHTML=html||'';}

function populateGroup(gid) {
  var d = allData[gid]; if (!d) return;
  sv(gid+'-work-name', d.workName); sv(gid+'-theme', d.theme);
  sh(gid+'-work-name-display', d.workName||'暂未命名'); sh(gid+'-theme-display', d.theme);
  for (var m=0; m<5; m++) {
    sv(gid+'-member-name-'+m, d.members[m].name); sv(gid+'-member-duty-'+m, d.members[m].duty);
    sh(gid+'-member-name-'+m+'-display', d.members[m].name||'待填写'); sh(gid+'-member-duty-'+m+'-display', d.members[m].duty);
  }
  sv(gid+'-creative-idea', d.creativeOrigin.initialIdea); sh(gid+'-creative-idea-display', d.creativeOrigin.initialIdea||'暂无内容');
  sv(gid+'-creative-story', d.creativeOrigin.storySummary); sh(gid+'-creative-story-display', d.creativeOrigin.storySummary||'暂无内容');
  sv(gid+'-creative-prompt', d.creativeOrigin.textPrompt); sh(gid+'-creative-prompt-display', d.creativeOrigin.textPrompt||'暂无Prompt');
  for (var v=0; v<4; v++) {
    sv(gid+'-visual-desc-'+v, d.visualCreation[v].description); sh(gid+'-visual-desc-'+v+'-display', d.visualCreation[v].description||'暂无简介');
    sv(gid+'-visual-idea-'+v, d.visualCreation[v].creativeIdea); sh(gid+'-visual-idea-'+v+'-display', d.visualCreation[v].creativeIdea||'暂无创意思路');
    sv(gid+'-visual-prompt-'+v, d.visualCreation[v].prompt); sh(gid+'-visual-prompt-'+v+'-display', d.visualCreation[v].prompt||'暂无Prompt');
    updateImagePreview(gid, v, d.visualCreation[v].imageData);
  }
  for (var g=0; g<4; g++) {
    sv(gid+'-dynamic-prompt-'+g, d.dynamicGeneration[g].prompt); sh(gid+'-dynamic-prompt-'+g+'-display', d.dynamicGeneration[g].prompt||'暂无Prompt');
    sv(gid+'-dynamic-action-'+g, d.dynamicGeneration[g].actionDesign); sh(gid+'-dynamic-action-'+g+'-display', d.dynamicGeneration[g].actionDesign||'暂无');
    sv(gid+'-dynamic-camera-'+g, d.dynamicGeneration[g].cameraDesign); sh(gid+'-dynamic-camera-'+g+'-display', d.dynamicGeneration[g].cameraDesign||'暂无');
    sv(gid+'-dynamic-note-'+g, d.dynamicGeneration[g].creationNote); sh(gid+'-dynamic-note-'+g+'-display', d.dynamicGeneration[g].creationNote||'暂无');
    updateVideoPreview(gid, 'dynamic', g, d.dynamicGeneration[g]);
  }
  sv(gid+'-final-name', d.finalWork.workName); sh(gid+'-final-name-display', d.finalWork.workName||'暂未命名');
  sv(gid+'-final-summary', d.finalWork.workSummary); sh(gid+'-final-summary-display', d.finalWork.workSummary||'暂无简介');
  sv(gid+'-final-team', d.finalWork.teamSummary); sh(gid+'-final-team-display', d.finalWork.teamSummary||'暂无');
  updateVideoPreview(gid, 'final', 0, d.finalWork);
  for (var r=0; r<5; r++) {
    sv(gid+'-reflection-name-'+r, d.reflections[r].name); sh(gid+'-reflection-name-'+r+'-display', d.reflections[r].name||'待填写');
    sv(gid+'-reflection-harvest-'+r, d.reflections[r].harvest); sh(gid+'-reflection-harvest-'+r+'-display', d.reflections[r].harvest||'暂无');
    sv(gid+'-reflection-ai-'+r, d.reflections[r].aiAbility); sh(gid+'-reflection-ai-'+r+'-display', d.reflections[r].aiAbility||'暂无');
    sv(gid+'-reflection-future-'+r, d.reflections[r].futureUse); sh(gid+'-reflection-future-'+r+'-display', d.reflections[r].futureUse||'暂无');
  }
  if (splitView) updatePreviewPanel(gid);
}

// V3.0保存（本地+云端）
function saveAllData(silent) {
  collectCurrentGroupData();
  try {
    localStorage.setItem('csu-ai-works-data', JSON.stringify(allData));
    updateSaveIndicator(true);
    if (!silent) showToast('✅ 作品数据已保存！');
  } catch(e) {
    if (!silent) showToast('❌ 保存失败');
  }
  // 云端同步
  if (DB.isCloud()) {
    DB.data.saveGroupData(currentGroup, allData[currentGroup]).catch(function(){});
  }
}

function startAutoSave() {
  if (autoSaveTimer) clearInterval(autoSaveTimer);
  autoSaveTimer = setInterval(function(){
    collectCurrentGroupData();
    try { localStorage.setItem('csu-ai-works-data', JSON.stringify(allData)); updateSaveIndicator(true);
      var now = new Date(); var ts = ('0'+now.getHours()).slice(-2)+':'+('0'+now.getMinutes()).slice(-2);
      var el = document.getElementById('autoSaveTime'); if (el) el.textContent = '✓ '+ts;
    } catch(e) {}
    if (DB.isCloud()) { DB.data.saveGroupData(currentGroup, allData[currentGroup]).catch(function(){}); }
  }, 30000);
}

// ==================== 图片/视频预览（保留） ====================
function updateImagePreview(gid, index, imageData) {
  var imgEl = document.getElementById(gid+'-visual-img-'+index);
  var phEl = document.getElementById(gid+'-visual-placeholder-'+index);
  if (imgEl) {
    if (imageData) { imgEl.src = imageData; imgEl.style.display = 'block'; if (phEl) phEl.style.display = 'none'; }
    else { imgEl.style.display = 'none'; if (phEl) phEl.style.display = 'flex'; }
  }
}
function updateVideoPreview(gid, type, index, data) {
  var videoEl, phEl;
  if (type==='dynamic') { videoEl = document.getElementById(gid+'-dynamic-video-'+index); phEl = document.getElementById(gid+'-dynamic-vplaceholder-'+index); }
  else { videoEl = document.getElementById(gid+'-final-video'); phEl = document.getElementById(gid+'-final-vplaceholder'); }
  if (!videoEl) return;
  var blobKey = gid+'-'+type+'-'+index, blobURL = videoBlobURLs[blobKey];
  if (blobURL) { videoEl.src = blobURL; videoEl.style.display = 'block'; if (phEl) phEl.style.display = 'none'; }
  else if (data && data.videoThumbnail) { videoEl.poster = data.videoThumbnail; videoEl.style.display = 'block'; if (phEl) phEl.style.display = 'none'; }
  else { videoEl.style.display = 'none'; if (phEl) phEl.style.display = 'flex'; }
}

// ==================== 文件上传（保留） ====================
function handleImageUpload(input, gid, index) {
  var file = input.files[0]; if (!file) return;
  if (!file.type.match(/image\/(jpeg|png)/)) { showToast('⚠️ 仅支持 JPG/PNG'); input.value=''; return; }
  var fnEl = document.getElementById(gid+'-visual-filename-'+index); if (fnEl) fnEl.textContent = file.name;
  var reader = new FileReader();
  reader.onload = function(e) {
    compressImage(e.target.result, 1200, 0.75, function(compressed) {
      allData[gid].visualCreation[index].imageData = compressed;
      updateImagePreview(gid, index, compressed);
      markUnsaved();
      if (splitView) updatePreviewPanel(gid);
      // V3.0：云端上传
      if (DB.isCloud()) { DB.storage.uploadImage(gid, file).then(function(r){ if(r.ok&&!r.isBase64){ allData[gid].visualCreation[index].imageData = r.url; } }); }
    });
  };
  reader.readAsDataURL(file);
}
function handleDynamicVideoUpload(input, gid, index) {
  var file = input.files[0]; if (!file) return;
  if (!file.type.match(/video\/mp4/)) { showToast('⚠️ 仅支持 MP4'); input.value=''; return; }
  var fnEl = document.getElementById(gid+'-dynamic-vfilename-'+index); if (fnEl) fnEl.textContent = file.name;
  processVideoFile(file, gid, 'dynamic', index);
}
function handleFinalVideoUpload(input, gid) {
  var file = input.files[0]; if (!file) return;
  if (!file.type.match(/video\/mp4/)) { showToast('⚠️ 仅支持 MP4'); input.value=''; return; }
  var fnEl = document.getElementById(gid+'-final-vfilename'); if (fnEl) fnEl.textContent = file.name;
  processVideoFile(file, gid, 'final', 0);
}
function processVideoFile(file, gid, type, index) {
  var blobKey = gid+'-'+type+'-'+index;
  if (videoBlobURLs[blobKey]) URL.revokeObjectURL(videoBlobURLs[blobKey]);
  var blobURL = URL.createObjectURL(file); videoBlobURLs[blobKey] = blobURL;
  var dataRef = (type==='dynamic') ? allData[gid].dynamicGeneration[index] : allData[gid].finalWork;
  dataRef.videoData = file.name;
  updateVideoPreview(gid, type, index, dataRef);
  captureVideoThumbnail(blobURL, function(thumb){ dataRef.videoThumbnail = thumb; });
  markUnsaved();
  if (DB.isCloud()) { DB.storage.uploadVideo(gid, file).then(function(r){ if(r.ok&&!r.isBlob){ dataRef.videoData = r.url; } }); }
}
function captureVideoThumbnail(blobURL, cb) {
  var video = document.createElement('video'); video.crossOrigin='anonymous'; video.preload='metadata'; video.muted=true; video.src=blobURL;
  video.onloadeddata=function(){video.currentTime=1;};
  video.onseeked=function(){var c=document.createElement('canvas');c.width=640;c.height=360;c.getContext('2d').drawImage(video,0,0,c.width,c.height);cb(c.toDataURL('image/jpeg',0.7));video.pause();video.src='';video.load();};
  video.onerror=function(){cb('');};
  setTimeout(function(){if(!video.currentTime||video.currentTime===0)cb('');},5000);
}
function compressImage(dataURL, maxW, quality, cb) {
  var img = new Image(); img.onload=function(){var w=img.width,h=img.height;if(w>maxW){h=Math.round(h*(maxW/w));w=maxW;}var c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(img,0,0,w,h);cb(c.toDataURL('image/jpeg',quality));}; img.src=dataURL;
}

// ==================== 模式切换（保留） ====================
function switchMode(mode) {
  currentMode = mode;
  if (mode==='show') { collectCurrentGroupData(); populateAllGroups(); document.body.classList.add('show-mode'); toggleModeBtns(false); }
  else { document.body.classList.remove('show-mode'); toggleModeBtns(true); }
  if (mode==='show' && splitView) { toggleSplitView(); }
}
function toggleModeBtns(isEdit) {
  var be=document.getElementById('btnEditMode'), bs=document.getElementById('btnShowMode');
  if(be){if(isEdit)be.classList.add('active');else be.classList.remove('active');}
  if(bs){if(!isEdit)bs.classList.add('active');else bs.classList.remove('active');}
}
function populateAllGroups() { var gids=['xinghuo','zhichuang','guangying','weilai']; for(var i=0;i<gids.length;i++) populateGroup(gids[i]); }

// ==================== 小组切换（保留） ====================
function switchGroup(gid) {
  collectCurrentGroupData();
  populateGroup(gid);
  var sections = document.querySelectorAll('.group-section'); for (var i=0; i<sections.length; i++) sections[i].classList.remove('active');
  var target = document.getElementById(gid); if (target) { target.classList.add('active'); target.scrollIntoView({behavior:'smooth',block:'start'}); }
  var btns = document.querySelectorAll('.group-nav-btn'); for (var j=0; j<btns.length; j++) { btns[j].classList.remove('active'); if(btns[j].getAttribute('data-group')===gid) btns[j].classList.add('active'); }
  currentGroup = gid; updateSaveIndicator(true);
  if (splitView) updatePreviewPanel(gid);
  setTimeout(initScrollReveal, 100);
}

// ==================== 分屏预览（保留） ====================
function toggleSplitView() {
  splitView = !splitView; var btn = document.getElementById('btnSplitView');
  if (splitView) { document.body.classList.add('split-view'); if(btn)btn.classList.add('active');
    var panel = document.getElementById(currentGroup+'-preview-panel'); if(panel)panel.style.display='block';
    collectCurrentGroupData(); updatePreviewPanel(currentGroup); bindLiveInputEvents(currentGroup); }
  else { document.body.classList.remove('split-view'); if(btn)btn.classList.remove('active');
    var panels = document.querySelectorAll('.split-preview-col'); for(var i=0;i<panels.length;i++)panels[i].style.display='none';
    unbindLiveInputEvents(currentGroup); }
}
function updatePreviewPanel(gid) {
  var container = document.getElementById(gid+'-preview-content'); if(!container)return;
  var d=allData[gid]; if(!d)return;
  var h=''; h+='<div style="text-align:center;margin-bottom:16px;"><h3 style="font-size:1.3rem;color:var(--accent-blue);">'+d.groupName+'</h3><p style="color:var(--text-secondary);">'+(d.workName||'暂未命名')+'</p><p style="color:var(--text-muted);font-size:.8rem;">'+d.theme+'</p></div>';
  h+='<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:14px;">';
  for(var m=0;m<5;m++){h+='<div style="background:var(--bg-card);padding:6px 8px;border-radius:6px;text-align:center;font-size:.75rem;"><div style="color:var(--accent-cyan);font-weight:700;">'+MEMBER_ICONS[m]+' '+MEMBER_ROLES[m]+'</div><div style="color:var(--text-primary);">'+(d.members[m].name||'待填写')+'</div></div>';}
  h+='</div><div style="margin-bottom:14px;"><strong style="color:var(--accent-blue);">01 创意起点</strong><p style="font-size:.78rem;color:var(--text-secondary);margin:4px 0;">'+(d.creativeOrigin.initialIdea||'暂无')+'</p><p style="font-size:.78rem;color:var(--text-secondary);margin:4px 0;"><em>'+(d.creativeOrigin.storySummary||'暂无简介')+'</em></p></div>';
  h+='<div style="margin-bottom:14px;"><strong style="color:var(--accent-blue);">02 视觉创造</strong><div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:4px;">';
  for(var v=0;v<4;v++){h+='<div style="background:rgba(0,0,0,.3);aspect-ratio:16/9;border-radius:4px;overflow:hidden;">';if(d.visualCreation[v].imageData){h+='<img src="'+d.visualCreation[v].imageData+'" style="width:100%;height:100%;object-fit:cover;">';}else{h+='<div style="display:flex;align-items:center;justify-content:center;height:100%;color:var(--text-muted);font-size:.7rem;">暂无</div>';}h+='</div>';}
  h+='</div></div><div style="margin-bottom:14px;"><strong style="color:var(--accent-gold);">04 最终作品</strong><p style="font-size:.78rem;color:var(--text-secondary);">'+(d.finalWork.workName||'暂未命名')+'</p></div>';
  container.innerHTML = h;
}
function bindLiveInputEvents(gid) {
  var section = document.getElementById(gid); if(!section)return;
  section._liveHandler = function(e) {
    if(e.target.tagName==='INPUT'||e.target.tagName==='TEXTAREA'){
      var inputId=e.target.id; if(inputId){var del=document.getElementById(inputId+'-display');if(del){del.textContent=e.target.value||'暂无';}}
      clearTimeout(section._previewThrottle); section._previewThrottle=setTimeout(function(){updatePreviewPanel(gid);},300);
    }
  };
  section.addEventListener('input', section._liveHandler);
}
function unbindLiveInputEvents(gid) { var s=document.getElementById(gid); if(s&&s._liveHandler){s.removeEventListener('input',s._liveHandler);s._liveHandler=null;} }
function bindPreviewEvents(){}

// ==================== 导出（保留） ====================
function handleExport() { collectCurrentGroupData(); var d=allData[currentGroup]; if(!d)return; showToast('📦 正在生成...'); var html=generateExportHTML(currentGroup,d); var blob=new Blob([html],{type:'text/html;charset=utf-8'}); var url=URL.createObjectURL(blob); var a=document.createElement('a');a.href=url;a.download=GROUP_NAMES[currentGroup]+'作品集.html';document.body.appendChild(a);a.click();document.body.removeChild(a);URL.revokeObjectURL(url);showToast('✅ 作品包已导出！'); }
function generateExportHTML(gid, d) {
  var h='<!DOCTYPE html>\n<html lang="zh-CN">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width,initial-scale=1.0">\n<title>'+d.groupName+' — AI短片作品集</title>\n<style>\n';
  h+='body{background:#0c0c24;color:#e4e4f0;font-family:"PingFang SC","Microsoft YaHei",sans-serif;max-width:900px;margin:0 auto;padding:20px;line-height:1.8}\n';
  h+='h1{text-align:center;background:linear-gradient(135deg,#00d4ff,#5090ff);-webkit-background-clip:text;-webkit-text-fill-color:transparent}\n';
  h+='.card{background:rgba(18,18,45,.7);border:1px solid rgba(90,130,255,.18);border-radius:16px;padding:20px;margin:20px 0}\n.img-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:16px}\n.img-grid img{width:100%;border-radius:8px}\n';
  h+='.code{background:rgba(5,5,18,.85);border:1px solid rgba(0,212,255,.2);border-radius:8px;padding:14px;font-family:Consolas,monospace;font-size:.85rem;color:#00d4ff;white-space:pre-wrap;position:relative}\n';
  h+='.copy-btn{position:absolute;top:8px;right:8px;padding:4px 12px;background:rgba(80,144,255,.2);border:1px solid rgba(80,144,255,.3);border-radius:20px;color:#5090ff;cursor:pointer;font-size:.75rem}\n';
  h+='</style>\n</head>\n<body>\n<h1>'+d.groupName+'</h1>\n<p style="text-align:center;color:#b0b8d0;">'+(d.workName||'AI短片作品')+'</p>\n<p style="text-align:center;color:#7a84a0;">'+d.theme+'</p>\n';
  h+='<div class="card"><h2 style="color:#00d4ff;">🎬 创作团队</h2>';
  for(var m=0;m<5;m++){h+='<div style="display:inline-block;background:rgba(18,18,45,.7);border-radius:12px;padding:14px;margin:6px;text-align:center;min-width:140px"><div style="font-size:1.5rem;">'+MEMBER_ICONS[m]+'</div><strong style="color:#00d4ff;">'+MEMBER_ROLES[m]+'</strong><br>'+(d.members[m].name||'待填写')+'</div>';}
  h+='</div><div class="card"><h2 style="color:#5090ff;">01 创意起点</h2><p>'+(d.creativeOrigin.initialIdea||'暂无')+'</p><p>'+(d.creativeOrigin.storySummary||'暂无')+'</p><div class="code"><button class="copy-btn" onclick="navigator.clipboard.writeText(this.nextElementSibling.textContent)">📋</button><code>'+(d.creativeOrigin.textPrompt||'暂无')+'</code></div></div>';
  h+='<div class="card"><h2 style="color:#5090ff;">02 视觉创造</h2><div class="img-grid">';
  for(var v=0;v<4;v++){h+='<div><h4 style="color:#00d4ff;">'+SHOT_NAMES[v]+'</h4>';if(d.visualCreation[v].imageData){h+='<img src="'+d.visualCreation[v].imageData+'">';}h+='<p>'+(d.visualCreation[v].description||'暂无')+'</p><p>'+(d.visualCreation[v].creativeIdea||'暂无')+'</p></div>';}
  h+='</div></div><div class="card"><h2 style="color:#f0c060;">04 最终作品</h2><h3>'+(d.finalWork.workName||'AI短片')+'</h3><p>'+(d.finalWork.workSummary||'暂无')+'</p></div>';
  h+='<p style="text-align:center;color:#7a84a0;margin-top:30px;">中南大学"知行计划"——向往的大学校园<br>AI夏令营 · 高中生AI短片创作成果</p>\n</body>\n</html>';
  return h;
}

// ==================== 按钮操作（保留） ====================
function handleSave() { saveAllData(); }
function handleClear() {
  showConfirm('确认清空','将清空「'+GROUP_NAMES[currentGroup]+'」的所有内容。\n此操作不可撤销！',function(){
    allData[currentGroup]=createDefaultData(GROUP_NAMES[currentGroup]);var keys=[];for(var k in videoBlobURLs){if(videoBlobURLs.hasOwnProperty(k)&&k.indexOf(currentGroup+'-')===0){URL.revokeObjectURL(videoBlobURLs[k]);keys.push(k);}}for(var i=0;i<keys.length;i++)delete videoBlobURLs[keys[i]];
    resetGroupFileInputs(currentGroup);populateGroup(currentGroup);saveAllData(true);
    if(splitView)updatePreviewPanel(currentGroup);showToast('🗑️ '+GROUP_NAMES[currentGroup]+' 已清空');
  });
}
function resetGroupFileInputs(gid){var s=document.getElementById(gid);if(!s)return;var ins=s.querySelectorAll('input[type="file"]');for(var i=0;i<ins.length;i++)ins[i].value='';var ns=s.querySelectorAll('.file-name');for(var j=0;j<ns.length;j++)ns[j].textContent='';}

// ==================== 确认框/灯箱/复制/Toast（保留） ====================
function showConfirm(t,m,fn){var o=document.getElementById('confirmOverlay'),te=document.getElementById('confirmTitle'),me=document.getElementById('confirmMessage'),cb=document.getElementById('confirmBtn');if(te)te.textContent=t;if(me)me.textContent=m;if(o)o.classList.add('active');if(cb){var nb=cb.cloneNode(true);cb.parentNode.replaceChild(nb,cb);nb.addEventListener('click',function(){closeConfirm();if(fn)fn();});}}
function closeConfirm(){var o=document.getElementById('confirmOverlay');if(o)o.classList.remove('active');}
function openLightbox(gid,idx){var evt=window.event;if(evt){var t=evt.target;if(t&&(t.closest('.copy-btn')||t.closest('button')))return;}var img=document.getElementById(gid+'-visual-img-'+idx);if(!img||img.style.display==='none')return;var lb=document.getElementById('lightbox'),lbi=document.getElementById('lightboxImg');if(lb&&lbi&&img.src){lbi.src=img.src;lb.classList.add('active');document.body.style.overflow='hidden';}}
function closeLightbox(){var lb=document.getElementById('lightbox');if(lb){lb.classList.remove('active');document.body.style.overflow='';}}
function copyPrompt(gid,type,idx){var t='';if(type==='creative')t=allData[gid].creativeOrigin.textPrompt;else t=allData[gid].visualCreation[idx].prompt;if(!t||!t.trim()){showToast('⚠️ 暂无Prompt');return;}if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(function(){showToast('✅ 已复制！');}).catch(function(){_fc(t);});}else{_fc(t);}}
function _fc(tx){var ta=document.createElement('textarea');ta.value=tx;ta.style.cssText='position:fixed;opacity:0';document.body.appendChild(ta);ta.select();try{document.execCommand('copy');showToast('✅ 已复制！');}catch(e){showToast('❌ 复制失败');}document.body.removeChild(ta);}
function showToast(m){var t=document.getElementById('toast');if(!t)return;t.textContent=m;t.classList.add('show');if(t._to)clearTimeout(t._to);t._to=setTimeout(function(){t.classList.remove('show');},2500);}
function markUnsaved(){updateSaveIndicator(false);}
function updateSaveIndicator(isSaved){var d=document.getElementById('saveDot'),l=document.getElementById('saveLabel');if(d)d.className='save-dot '+(isSaved?'saved':'unsaved');if(l)l.textContent=isSaved?'已保存':'未保存';}

// ==================== 粒子背景（保留） ====================
function initParticleBackground(){
  var c=document.getElementById('particleCanvas');if(!c)return;var ctx=c.getContext('2d'),ps=[],n=65,md=135;
  function rs(){c.width=window.innerWidth;c.height=window.innerHeight;}rs();window.addEventListener('resize',rs);
  for(var i=0;i<n;i++)ps.push({x:Math.random()*c.width,y:Math.random()*c.height,vx:(Math.random()-.5)*.45,vy:(Math.random()-.5)*.45,r:Math.random()*1.8+.7,o:Math.random()*.4+.12});
  (function anim(){ctx.clearRect(0,0,c.width,c.height);
    for(var i=0;i<ps.length;i++){var p=ps[i];p.x+=p.vx;p.y+=p.vy;if(p.x<0||p.x>c.width)p.vx*=-1;if(p.y<0||p.y>c.height)p.vy*=-1;ctx.beginPath();ctx.arc(p.x,p.y,p.r,0,Math.PI*2);ctx.fillStyle='rgba(80,144,255,'+p.o+')';ctx.fill();
      for(var j=i+1;j<ps.length;j++){var p2=ps[j],dx=p.x-p2.x,dy=p.y-p2.y,dist=Math.sqrt(dx*dx+dy*dy);if(dist<md){ctx.beginPath();ctx.moveTo(p.x,p.y);ctx.lineTo(p2.x,p2.y);ctx.strokeStyle='rgba(139,92,246,'+((1-dist/md)*.1)+')';ctx.lineWidth=.5;ctx.stroke();}}}
    requestAnimationFrame(anim);})();
}

// ==================== 滚动动画（保留） ====================
function initScrollReveal(){var els=document.querySelectorAll('.content-plate,.member-card,.image-card,.video-card,.reflection-card');for(var i=0;i<els.length;i++){if(!els[i].classList.contains('reveal'))els[i].classList.add('reveal');}checkReveal();}
function checkReveal(){var rs=document.querySelectorAll('.reveal'),wh=window.innerHeight;for(var i=0;i<rs.length;i++){if(rs[i].getBoundingClientRect().top<wh-90)rs[i].classList.add('visible');}}
var _st=null;window.addEventListener('scroll',function(){if(_st)return;_st=setTimeout(function(){_st=null;checkReveal();},60);});setTimeout(checkReveal,400);

// 视频互斥
document.addEventListener('play',function(e){if(e.target.tagName==='VIDEO'){var s=e.target.closest('.group-section');if(!s)return;var vs=s.querySelectorAll('video');for(var i=0;i<vs.length;i++){if(vs[i]!==e.target&&!vs[i].paused)vs[i].pause();}}},true);


// ================================================================
//  V3.0 新增：教师后台
// ================================================================
async function refreshAdminDashboard() {
  var user = DB.auth.getCurrentUser();
  if (!user || user.role !== 'teacher') { navigateTo('login','teacher'); return; }

  // 显示用户信息
  var infoEl = document.getElementById('admin-user-info');
  if (infoEl) infoEl.textContent = '👤 ' + (user.groupName || user.account);

  // 获取四组状态
  var statuses = await DB.data.getAllGroupsStatus();
  var container = document.getElementById('admin-group-cards');
  if (!container) return;

  var icons = { xinghuo:'🔥', zhichuang:'💡', guangying:'✨', weilai:'🚀' };
  var html = '';
  for (var i = 0; i < statuses.length; i++) {
    var s = statuses[i];
    var totalChecks = 4; // 故事+图片+视频+最终
    var completed = 0;
    if (s.hasStory) completed++;
    if (s.imageCount >= 4) completed++;
    if (s.videoCount >= 4) completed++;
    if (s.hasFinal) completed++;
    var progressPercent = Math.round((completed / totalChecks) * 100);

    html += '<div class="admin-group-card" onclick="adminJumpToGroup(\''+s.id+'\')">';
    html += '<div class="agc-header"><span class="agc-icon">'+(icons[s.id]||'📁')+'</span><span class="agc-name">'+s.name+'</span>';
    html += '<span style="margin-left:auto;">'+(s.published ? '<span class="admin-badge published">已发布</span>' : '<span class="admin-badge draft">未发布</span>')+'</span></div>';
    html += '<div class="agc-stats">';
    html += '<div class="admin-stat-item '+(s.hasStory?'done':'pending')+'"><div class="stat-num">'+(s.hasStory?'✓':'—')+'</div><div class="stat-label">故事完成</div></div>';
    html += '<div class="admin-stat-item '+(s.imageCount>=4?'done':'pending')+'"><div class="stat-num">'+s.imageCount+'/4</div><div class="stat-label">图片上传</div></div>';
    html += '<div class="admin-stat-item '+(s.videoCount>=4?'done':'pending')+'"><div class="stat-num">'+s.videoCount+'/4</div><div class="stat-label">视频上传</div></div>';
    html += '<div class="admin-stat-item '+(s.hasFinal?'done':'pending')+'"><div class="stat-num">'+(s.hasFinal?'✓':'—')+'</div><div class="stat-label">最终作品</div></div>';
    html += '</div>';
    html += '<div style="background:rgba(10,10,28,.5);border-radius:20px;height:6px;margin-bottom:12px;"><div style="background:var(--gradient-1);height:100%;border-radius:20px;width:'+progressPercent+'%;transition:width .5s ease;"></div></div>';
    html += '<div class="admin-card-actions">';
    html += '<button class="toolbar-btn" onclick="event.stopPropagation();adminEnterWorkspace(\''+s.id+'\')">✏️ 编辑</button>';
    html += '<button class="toolbar-btn" onclick="event.stopPropagation();adminTogglePublish(\''+s.id+'\','+s.published+')">'+(s.published?'👁️ 取消发布':'📢 发布展示')+'</button>';
    html += '</div></div>';
  }
  container.innerHTML = html;
}

function adminJumpToGroup(gid) {
  currentGroup = gid;
  navigateTo('workspace');
}

function adminEnterWorkspace(gid) {
  currentGroup = gid;
  navigateTo('workspace');
}

async function adminTogglePublish(gid, currentStatus) {
  await DB.data.setPublishStatus(gid, !currentStatus);
  showToast(currentStatus ? '已取消发布' : '✅ 已发布！访客可查看');
  refreshAdminDashboard();
}


// ================================================================
//  V3.0 新增：公开展示页
// ================================================================
async function refreshExhibition() {
  var statuses = await DB.data.getAllGroupsStatus();
  var container = document.getElementById('exhibition-group-cards');
  if (!container) return;

  var icons = { xinghuo:'🔥', zhichuang:'💡', guangying:'✨', weilai:'🚀' };
  var html = '';
  for (var i = 0; i < statuses.length; i++) {
    var s = statuses[i];
    var allDataLocal = allData[s.id] || {};
    var coverImg = '';
    // 取第一张图片作为封面
    if (allDataLocal.visualCreation && allDataLocal.visualCreation[0] && allDataLocal.visualCreation[0].imageData) {
      coverImg = allDataLocal.visualCreation[0].imageData;
    }

    html += '<div class="exhibition-card" onclick="showGroupExhibition(\''+s.id+'\')">';
    html += '<div class="ex-cover">';
    if (coverImg) { html += '<img src="'+coverImg+'" style="width:100%;height:100%;object-fit:cover;">'; }
    else { html += '<span>'+ (icons[s.id]||'📁') +'</span>'; }
    html += '</div><div class="ex-body">';
    html += '<div class="ex-name">'+s.name+'</div>';
    html += '<div class="ex-work">'+ (allDataLocal.workName || 'AI短片作品') +'</div>';
    html += '<div class="ex-meta"><span>🖼️ '+s.imageCount+'张图片</span><span>🎬 '+s.videoCount+'段视频</span>';
    if (s.hasFinal) html += '<span>✅ 有成品</span>';
    html += '</div></div></div>';
  }
  container.innerHTML = html;

  // 隐藏详情区
  var detail = document.getElementById('exhibition-detail');
  if (detail) detail.style.display = 'none';
}

// 查看单个小组完整展示
function showGroupExhibition(gid) {
  var d = allData[gid];
  if (!d) return;

  // 加载该组数据
  var saved = localStorage.getItem('csu-ai-works-data');
  if (saved) { try { var parsed = JSON.parse(saved); if (parsed[gid]) d = parsed[gid]; } catch(e) {} }

  var container = document.getElementById('exhibition-group-cards');
  if (!container) return;

  var html = '<div class="exhibition-detail" id="exhibition-detail">';
  html += '<button class="toolbar-btn ex-back-btn" onclick="refreshExhibition()">← 返回作品列表</button>';
  html += '<div class="ex-group-header"><h2 style="font-size:1.8rem;color:var(--accent-blue);">'+d.groupName+'</h2>';
  html += '<p style="color:var(--text-secondary);font-size:1.1rem;">'+ (d.workName||'AI短片作品') +'</p>';
  html += '<p style="color:var(--text-muted);">'+ (d.theme||'《向往的大学校园》') +'</p></div>';

  // 团队
  html += '<div class="content-plate" style="margin-bottom:20px;"><div class="plate-header"><span class="plate-num">🎬</span><h3 class="plate-title">创作团队</h3></div><div class="plate-body"><div class="team-cards">';
  for (var m=0; m<5; m++) {
    html += '<div class="member-card"><div class="member-avatar"><div class="avatar-placeholder">'+MEMBER_ICONS[m]+'</div></div><div class="member-info"><h4 class="member-role">'+MEMBER_ROLES[m]+'</h4><p class="member-name-display">'+(d.members[m].name||'待填写')+'</p><p class="member-duty">'+d.members[m].duty+'</p></div></div>';
  }
  html += '</div></div></div>';

  // 创意起点
  html += '<div class="content-plate" style="margin-bottom:20px;"><div class="plate-header"><span class="plate-num">01</span><h3 class="plate-title">创意起点</h3></div><div class="plate-body">';
  html += '<div class="content-module"><h4 class="module-title">💭 最初想法</h4><div class="display-box">'+(d.creativeOrigin.initialIdea||'暂无内容')+'</div></div>';
  html += '<div class="content-module"><h4 class="module-title">📖 故事简介</h4><div class="display-box">'+(d.creativeOrigin.storySummary||'暂无内容')+'</div></div>';
  html += '<div class="content-module"><h4 class="module-title">🤖 文生文Prompt</h4><div class="code-block-wrapper"><button class="copy-btn" onclick="navigator.clipboard.writeText(this.nextElementSibling.textContent);showToast(\'✅ 已复制\')">📋 复制</button><pre class="code-block"><code>'+(d.creativeOrigin.textPrompt||'暂无Prompt')+'</code></pre></div></div>';
  html += '</div></div>';

  // 视觉创造
  html += '<div class="content-plate" style="margin-bottom:20px;"><div class="plate-header"><span class="plate-num">02</span><h3 class="plate-title">视觉创造</h3></div><div class="plate-body"><div class="image-grid">';
  for (var v=0; v<4; v++) {
    html += '<div class="image-card" onclick="openExhibitionLightbox(\''+gid+'\','+v+')"><div class="image-frame">';
    if (d.visualCreation[v].imageData) { html += '<img src="'+d.visualCreation[v].imageData+'" alt="'+SHOT_NAMES[v]+'">'; }
    else { html += '<div class="image-placeholder"><span class="placeholder-icon">🖼️</span><span class="placeholder-text">暂无素材</span></div>'; }
    html += '</div><div class="image-info"><h5 class="image-name">🎞️ '+SHOT_NAMES[v]+'</h5>';
    html += '<p class="image-desc">'+(d.visualCreation[v].description||'暂无简介')+'</p>';
    html += '<p class="image-creative"><strong>创意思路：</strong>'+(d.visualCreation[v].creativeIdea||'暂无')+'</p>';
    html += '<div class="code-block-wrapper small"><button class="copy-btn" onclick="event.stopPropagation();navigator.clipboard.writeText(this.nextElementSibling.textContent)">📋</button><pre class="code-block"><code>'+(d.visualCreation[v].prompt||'暂无Prompt')+'</code></pre></div>';
    html += '</div></div>';
  }
  html += '</div></div></div>';

  // 动态生成
  html += '<div class="content-plate" style="margin-bottom:20px;"><div class="plate-header"><span class="plate-num">03</span><h3 class="plate-title">动态生成</h3></div><div class="plate-body"><div class="video-grid">';
  for (var g=0; g<4; g++) {
    html += '<div class="video-card"><div class="video-frame">';
    if (d.dynamicGeneration[g].videoThumbnail) {
      html += '<img src="'+d.dynamicGeneration[g].videoThumbnail+'" style="width:100%;height:100%;object-fit:cover;">';
    } else { html += '<div class="video-placeholder"><span class="placeholder-icon">🎬</span><span class="placeholder-text">暂无素材</span></div>'; }
    html += '</div><div class="video-info"><h5 class="video-name">🎥 镜头'+(g+1)+'视频</h5>';
    html += '<div class="video-detail"><span class="info-label">视频Prompt：</span>'+(d.dynamicGeneration[g].prompt||'暂无')+'</div>';
    html += '<div class="video-detail"><span class="info-label">动作设计：</span>'+(d.dynamicGeneration[g].actionDesign||'暂无')+'</div>';
    html += '<div class="video-detail"><span class="info-label">镜头设计：</span>'+(d.dynamicGeneration[g].cameraDesign||'暂无')+'</div>';
    html += '<div class="video-detail"><span class="info-label">创作说明：</span>'+(d.dynamicGeneration[g].creationNote||'暂无')+'</div>';
    html += '</div></div>';
  }
  html += '</div></div></div>';

  // 最终作品
  html += '<div class="content-plate final-work-plate"><div class="plate-header"><span class="plate-num">04</span><h3 class="plate-title">最终作品</h3></div><div class="plate-body">';
  html += '<div class="final-video-frame">';
  var fvBlob = videoBlobURLs[gid+'-final-0'];
  if (fvBlob) { html += '<video src="'+fvBlob+'" controls class="final-video"></video>'; }
  else { html += '<div class="video-placeholder"><span class="placeholder-icon">🎬</span></div>'; }
  html += '</div>';
  html += '<div class="final-work-info"><div><h3 style="color:var(--accent-gold);">'+ (d.finalWork.workName||'AI短片') +'</h3></div>';
  html += '<div><p>'+(d.finalWork.workSummary||'暂无简介')+'</p></div>';
  html += '<div><p><strong>团队总结：</strong>'+(d.finalWork.teamSummary||'暂无')+'</p></div></div>';
  html += '<div class="production-flow"><h4 class="flow-subtitle">🎯 制作流程</h4><div class="prod-flow-steps"><div class="prod-step"><span class="prod-step-icon">📝</span><span class="prod-step-label">文生文</span></div><span class="prod-arrow">↓</span><div class="prod-step"><span class="prod-step-icon">🎨</span><span class="prod-step-label">文生图</span></div><span class="prod-arrow">↓</span><div class="prod-step"><span class="prod-step-icon">🎬</span><span class="prod-step-label">图生视频</span></div><span class="prod-arrow">↓</span><div class="prod-step"><span class="prod-step-icon">🏆</span><span class="prod-step-label">最终成片</span></div></div></div>';
  html += '</div></div>';

  // 感悟
  html += '<div class="reflection-section"><h3 class="section-subtitle">💬 成员创作感悟</h3><div class="reflection-cards">';
  for (var r=0; r<5; r++) {
    html += '<div class="reflection-card"><div class="reflection-header"><span class="reflection-role">'+MEMBER_ICONS[r]+' '+MEMBER_ROLES[r]+'</span><span class="reflection-name-display">'+(d.reflections[r].name||'待填写')+'</span></div><div class="reflection-body">';
    html += '<div class="reflection-item"><strong>我的收获：</strong>'+(d.reflections[r].harvest||'暂无')+'</div>';
    html += '<div class="reflection-item"><strong>AI最重要的能力：</strong>'+(d.reflections[r].aiAbility||'暂无')+'</div>';
    html += '<div class="reflection-item"><strong>未来如何使用AI：</strong>'+(d.reflections[r].futureUse||'暂无')+'</div>';
    html += '</div></div>';
  }
  html += '</div></div></div>';

  container.innerHTML = html;
  container.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// 展示页灯箱
function openExhibitionLightbox(gid, index) {
  var d = allData[gid];
  if (!d || !d.visualCreation[index] || !d.visualCreation[index].imageData) return;
  var lb = document.getElementById('lightbox'), lbi = document.getElementById('lightboxImg');
  if (lb && lbi) { lbi.src = d.visualCreation[index].imageData; lb.classList.add('active'); document.body.style.overflow = 'hidden'; }
}

// ==================== 页面初始化 ====================
document.addEventListener('DOMContentLoaded', function() {
  // V3.2: 恢复用户自定义密码
  DB.auth.restoreCustomPasswords();
  // 确保首页默认显示
  navigateTo('landing');
  initParticleBackground();
  // 预加载数据
  initAllData();
  // ESC关闭弹窗（含密码修改框）
  document.addEventListener('keydown', function(e) { if (e.key === 'Escape') { closeLightbox(); closeConfirm(); closePasswordDialog(); } });
});
