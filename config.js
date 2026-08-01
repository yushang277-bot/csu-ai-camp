/* ================================================================
   config.js — 平台配置文件 V3.2
   填入Supabase凭证后自动切换为云端模式，留空则使用localStorage本地模式
   所有账号默认密码：000（登录后可自行修改）
   ================================================================ */

var APP_CONFIG = {
  // ========== Supabase配置 ==========
  // 在 https://supabase.com 创建项目后，将下面两个值替换为实际凭证
  supabase: {
    url: 'https://rqtdzfuuyaeyxlasihyi.supabase.co',
    anonKey: 'sb_publishable_MgTRG9H6vrW-7jm41gCVfw_7OY4r51s',
    serviceKey: ''     // 仅服务器端使用，不部署到公网
  },

  // ========== 应用信息 ==========
  appName: '中南大学"知行计划"AI短片创作平台',
  appSubtitle: '《向往的大学校园》AI作品创作与展示系统',

  // ========== 默认密码（所有账号统一初始密码） ==========
  defaultPassword: '000',

  // ========== 教师账号（本地模式） ==========
  teacherAccount: {
    username: 'teacher',
    password: '000'
  },

  // ========== 四组学生账号（本地模式） ==========
  // 默认密码均为 000，学生登录后可在工作台修改
  studentAccounts: {
    xinghuo:    { groupName: '星火先锋组', password: '000' },
    zhichuang:  { groupName: '智创先锋组', password: '000' },
    guangying:  { groupName: '光影先锋组', password: '000' },
    weilai:     { groupName: '未来先锋组', password: '000' }
  },

  // ========== 检测是否已配置云端 ==========
  isCloudReady: function() {
    return !!(this.supabase.url && this.supabase.anonKey);
  }
};
