/* ================================================================
   supabase-service.js V3.1 — Supabase数据服务层
   - 云端模式：通过Supabase JS SDK操作Auth/DB/Storage
   - 本地模式：localStorage（开箱即用，无需任何配置）
   填入config.js凭证后自动切换，业务代码零改动
   ================================================================ */

var DB = (function() {
  'use strict';

  var client = null;       // Supabase客户端（anon key，用于读取）
  var adminClient = null;  // Supabase管理员客户端（service key，用于写入）
  var mode = 'local';      // 'local' | 'cloud'
  var initialized = false;

  // ==================== 初始化 ====================
  function init() {
    if (initialized) return;
    initialized = true;

    // 检查是否配置了Supabase凭证
    if (!APP_CONFIG.isCloudReady()) {
      mode = 'local';
      console.log('💻 [DB] 本地存储模式 — 数据保存在浏览器localStorage中');
      return;
    }

    // 检查Supabase SDK是否加载
    if (typeof supabase === 'undefined' || !supabase.createClient) {
      mode = 'local';
      console.warn('⚠️ [DB] Supabase SDK未加载，降级为本地模式。请检查网络连接。');
      return;
    }

    // 创建Supabase客户端
    // - client: 使用anon key，用于读取操作
    // - adminClient: 使用service key，用于写入操作（绕过RLS）
    try {
      // 优先使用service key（可读写+绕过RLS），否则用anon key（仅读取）
      var effectiveKey = APP_CONFIG.supabase.serviceKey || APP_CONFIG.supabase.anonKey;
      client = supabase.createClient(APP_CONFIG.supabase.url, effectiveKey);

      mode = 'cloud';
      console.log('☁️ [DB] Supabase云端模式已激活');
      console.log('   项目URL:', APP_CONFIG.supabase.url);
      console.log('   数据表: groups, members, stories, images, videos, final_projects');
    } catch (e) {
      mode = 'local';
      console.error('❌ [DB] Supabase初始化失败:', e.message);
    }
  }

  // ==================== localStorage辅助 ====================
  function lsGet(key) {
    try { var v = localStorage.getItem(key); return v ? JSON.parse(v) : null; }
    catch (e) { return null; }
  }
  function lsSet(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; }
    catch (e) { return false; }
  }

  // ==================== 密码哈希（简单SHA-256，用于Supabase学生密码存储） ====================
  async function hashPassword(password) {
    // 使用Web Crypto API
    var encoder = new TextEncoder();
    var data = encoder.encode(password);
    var hashBuffer = await crypto.subtle.digest('SHA-256', data);
    var hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(function(b) { return b.toString(16).padStart(2, '0'); }).join('');
  }


  // ================================================================
  //  认证模块 Auth
  // ================================================================
  var Auth = {

    /**
     * 登录
     * @param {string} account — 账号名
     * @param {string} password — 密码
     * @returns {object} { ok, user?, error? }
     */
    login: async function(account, password) {
      init();

      // ===== 云端模式 =====
      if (mode === 'cloud' && client) {
        // 教师登录 → 使用Supabase Auth
        if (account === 'teacher' || account === APP_CONFIG.teacherAccount.username) {
          var teacherEmail = account + '@csu-ai.camp';
          var { data: authData, error: authError } = await client.auth.signInWithPassword({
            email: teacherEmail,
            password: password
          });

          if (authError) {
            // 尝试用配置中的教师备用密码
            if (password === APP_CONFIG.teacherAccount.password) {
              // 本地教师密码匹配，但Supabase Auth未创建
              return { ok: true, user: { account: 'teacher', role: 'teacher', groupId: null, groupName: '教师/助教', isLocal: true } };
            }
            return { ok: false, error: '教师账号或密码错误' };
          }

          return { ok: true, user: { account: 'teacher', role: 'teacher', groupId: null, groupName: '教师/助教', supabaseUser: authData.user } };
        }

        // 学生登录 → 查询groups表
        var { data: groupData, error: groupError } = await client
          .from('groups')
          .select('*')
          .eq('account', account)
          .single();

        if (groupError || !groupData) {
          return { ok: false, error: '小组账号不存在' };
        }

        // 验证密码
        var hashedInput = await hashPassword(password);
        if (hashedInput !== groupData.password_hash && password !== groupData.password_hash) {
          // 兼容未哈希的密码（首次迁移时）
          return { ok: false, error: '密码错误' };
        }

        return {
          ok: true,
          user: {
            account: account,
            role: 'student',
            groupId: account,
            groupName: groupData.group_name || account
          }
        };
      }

      // ===== 本地模式 =====
      // 教师
      if (account === APP_CONFIG.teacherAccount.username && password === APP_CONFIG.teacherAccount.password) {
        return { ok: true, user: { account: 'teacher', role: 'teacher', groupId: null, groupName: '教师/助教' } };
      }
      // 学生
      var studentInfo = APP_CONFIG.studentAccounts[account];
      if (studentInfo && password === studentInfo.password) {
        return { ok: true, user: { account: account, role: 'student', groupId: account, groupName: studentInfo.groupName } };
      }
      return { ok: false, error: '账号或密码错误' };
    },

    /** 修改密码 */
    changePassword: async function(account, oldPassword, newPassword) {
      init();
      if (!newPassword || newPassword.length < 3) {
        return { ok: false, error: '新密码至少3位' };
      }

      if (mode === 'cloud' && client) {
        // 教师通过Supabase Auth修改
        if (account === 'teacher') {
          var { error } = await client.auth.updateUser({ password: newPassword });
          if (error) return { ok: false, error: error.message };
          return { ok: true };
        }
        // 学生：验证旧密码后更新groups表
        var { data: group } = await client.from('groups').select('password_hash').eq('account', account).single();
        if (!group) return { ok: false, error: '账号不存在' };
        var oldHash = await hashPassword(oldPassword);
        if (oldHash !== group.password_hash && oldPassword !== group.password_hash) {
          return { ok: false, error: '原密码错误' };
        }
        var newHash = await hashPassword(newPassword);
        var { error } = await client.from('groups').update({ password_hash: newHash }).eq('account', account);
        if (error) return { ok: false, error: error.message };
        return { ok: true };
      }

      // 本地模式：更新config中的密码（仅session级别）+ 更新localStorage备份
      if (account === APP_CONFIG.teacherAccount.username) {
        if (oldPassword !== APP_CONFIG.teacherAccount.password) {
          return { ok: false, error: '原密码错误' };
        }
        APP_CONFIG.teacherAccount.password = newPassword;
        // 保存到localStorage
        lsSet('csu-custom-passwords', {
          teacher: newPassword,
          students: lsGet('csu-custom-passwords') ? lsGet('csu-custom-passwords').students : {}
        });
        return { ok: true };
      }

      var studentInfo = APP_CONFIG.studentAccounts[account];
      if (!studentInfo) return { ok: false, error: '账号不存在' };
      if (oldPassword !== studentInfo.password) {
        return { ok: false, error: '原密码错误' };
      }
      APP_CONFIG.studentAccounts[account].password = newPassword;
      // 保存到localStorage（页面刷新后仍然有效）
      var saved = lsGet('csu-custom-passwords') || { teacher: null, students: {} };
      saved.students[account] = newPassword;
      lsSet('csu-custom-passwords', saved);
      return { ok: true };
    },

    /** 登出 */
    logout: async function() {
      sessionStorage.removeItem('csu-current-user');
      if (mode === 'cloud' && client) {
        await client.auth.signOut().catch(function(){});
      }
    },

    /** 页面加载时恢复自定义密码 */
    restoreCustomPasswords: function() {
      var saved = lsGet('csu-custom-passwords');
      if (!saved) return;
      if (saved.teacher) APP_CONFIG.teacherAccount.password = saved.teacher;
      if (saved.students) {
        var gids = ['xinghuo','zhichuang','guangying','weilai'];
        for (var i = 0; i < gids.length; i++) {
          if (saved.students[gids[i]]) {
            APP_CONFIG.studentAccounts[gids[i]].password = saved.students[gids[i]];
          }
        }
      }
    },

    /** 获取当前登录用户 */
    getCurrentUser: function() {
      var u = sessionStorage.getItem('csu-current-user');
      return u ? JSON.parse(u) : null;
    },

    /** 保存当前用户到session */
    setCurrentUser: function(user) {
      // 不保存Supabase Auth对象到sessionStorage（太大）
      var slim = {
        account: user.account,
        role: user.role,
        groupId: user.groupId,
        groupName: user.groupName,
        isLocal: user.isLocal || false
      };
      sessionStorage.setItem('csu-current-user', JSON.stringify(slim));
    },

    isLoggedIn: function() { return !!Auth.getCurrentUser(); },
    getRole: function() { var u = Auth.getCurrentUser(); return u ? u.role : 'visitor'; }
  };


  // ================================================================
  //  数据模块 Data
  // ================================================================
  var Data = {

    /**
     * 读取小组完整数据
     */
    getGroupData: async function(gid) {
      init();

      if (mode === 'cloud' && client) {
        var result = {};

        // 1. 小组基本信息
        var { data: group } = await client.from('groups').select('*').eq('account', gid).single();
        if (group) {
          result.groupName = group.group_name || '';
          result.workName = group.work_name || '';
          result.theme = group.theme || '《向往的大学校园》';
        }

        // 2. 成员
        var { data: members } = await client.from('members').select('*').eq('group_id', gid).order('sort_order', { ascending: true });
        if (members && members.length > 0) {
          result.members = members.map(function(m) { return { role: m.role, name: m.name||'', duty: m.responsibility||'' }; });
        }

        // 3. 故事
        var { data: story } = await client.from('stories').select('*').eq('group_id', gid).single();
        if (story) {
          result.creativeOrigin = { initialIdea: story.idea||'', storySummary: story.summary||'', textPrompt: story.prompt||'' };
        }

        // 4. 图片
        var { data: images } = await client.from('images').select('*').eq('group_id', gid).order('sort_order', { ascending: true });
        if (images && images.length > 0) {
          result.visualCreation = images.map(function(im) {
            return { name: im.title||'', imageData: im.image_url||'', description: im.description||'', creativeIdea: im.creative_idea||'', prompt: im.prompt||'' };
          });
        }

        // 5. 视频
        var { data: videos } = await client.from('videos').select('*').eq('group_id', gid).order('sort_order', { ascending: true });
        if (videos && videos.length > 0) {
          result.dynamicGeneration = videos.map(function(v) {
            return { name: v.title||'', videoData: v.video_url||'', prompt: v.prompt||'', actionDesign: v.action_design||'', cameraDesign: v.camera_design||'', creationNote: v.creation_note||'' };
          });
        }

        // 6. 最终作品
        var { data: final } = await client.from('final_projects').select('*').eq('group_id', gid).single();
        if (final) {
          result.finalWork = { videoData: final.video_url||'', videoThumbnail: final.thumbnail_url||'', workName: final.title||'', workSummary: final.description||'', teamSummary: final.team_summary||'' };
        }

        // 7. 感悟
        var { data: reflections } = await client.from('reflections').select('*').eq('group_id', gid).order('sort_order', { ascending: true });
        if (reflections && reflections.length > 0) {
          result.reflections = reflections.map(function(r) {
            return { role: r.role, name: r.name||'', harvest: r.harvest||'', aiAbility: r.ai_ability||'', futureUse: r.future_use||'' };
          });
        }

        return result;
      }

      // 本地模式
      var allData = lsGet('csu-ai-works-data') || {};
      return allData[gid] || null;
    },

    /**
     * 保存小组数据（文本字段，不含文件）
     */
    saveGroupData: async function(gid, data) {
      init();

      if (mode === 'cloud' && client) {
        try {
          // 1. 更新小组基本信息
          await client.from('groups').upsert({
            account: gid,
            group_name: data.groupName || gid,
            work_name: data.workName || '',
            theme: data.theme || '《向往的大学校园》'
          }, { onConflict: 'account' });

          // 2. 更新成员（先删后插，保证一致性）
          if (data.members) {
            await client.from('members').delete().eq('group_id', gid);
            var memberRows = data.members.map(function(m, i) {
              return { group_id: gid, role: m.role, name: m.name||'', responsibility: m.duty||'', sort_order: i+1 };
            });
            if (memberRows.length > 0) {
              await client.from('members').insert(memberRows);
            }
          }

          // 3. 更新故事
          if (data.creativeOrigin) {
            await client.from('stories').upsert({
              group_id: gid,
              idea: data.creativeOrigin.initialIdea || '',
              summary: data.creativeOrigin.storySummary || '',
              prompt: data.creativeOrigin.textPrompt || ''
            }, { onConflict: 'group_id' });
          }

          // 4. 更新图片元数据（不含文件本身）
          if (data.visualCreation) {
            await client.from('images').delete().eq('group_id', gid);
            var imageRows = data.visualCreation.map(function(im, i) {
              return { group_id: gid, title: im.name||'', image_url: im.imageData||'', description: im.description||'', creative_idea: im.creativeIdea||'', prompt: im.prompt||'', sort_order: i+1 };
            });
            if (imageRows.length > 0) {
              await client.from('images').insert(imageRows);
            }
          }

          // 5. 更新视频元数据
          if (data.dynamicGeneration) {
            await client.from('videos').delete().eq('group_id', gid);
            var videoRows = data.dynamicGeneration.map(function(v, i) {
              return { group_id: gid, title: v.name||'', video_url: v.videoData||'', prompt: v.prompt||'', action_design: v.actionDesign||'', camera_design: v.cameraDesign||'', creation_note: v.creationNote||'', sort_order: i+1 };
            });
            if (videoRows.length > 0) {
              await client.from('videos').insert(videoRows);
            }
          }

          // 6. 更新最终作品
          if (data.finalWork) {
            await client.from('final_projects').upsert({
              group_id: gid,
              video_url: data.finalWork.videoData || '',
              thumbnail_url: data.finalWork.videoThumbnail || '',
              title: data.finalWork.workName || '',
              description: data.finalWork.workSummary || '',
              team_summary: data.finalWork.teamSummary || ''
            }, { onConflict: 'group_id' });
          }

          // 7. 更新感悟
          if (data.reflections) {
            await client.from('reflections').delete().eq('group_id', gid);
            var refRows = data.reflections.map(function(r, i) {
              return { group_id: gid, role: r.role, name: r.name||'', harvest: r.harvest||'', ai_ability: r.aiAbility||'', future_use: r.futureUse||'', sort_order: i+1 };
            });
            if (refRows.length > 0) {
              await client.from('reflections').insert(refRows);
            }
          }

          return { ok: true };
        } catch (e) {
          console.error('❌ [DB] 云端保存失败:', e.message);
          return { ok: false, error: e.message };
        }
      }

      // 本地模式
      var allData = lsGet('csu-ai-works-data') || {};
      allData[gid] = data;
      lsSet('csu-ai-works-data', allData);
      return { ok: true };
    },

    /**
     * 获取所有小组状态摘要（教师后台）
     */
    getAllGroupsStatus: async function() {
      init();
      var gids = ['xinghuo','zhichuang','guangying','weilai'];
      var names = ['星火先锋组','智创先锋组','光影先锋组','未来先锋组'];
      var result = [];

      if (mode === 'cloud' && client) {
        for (var i = 0; i < gids.length; i++) {
          var gid = gids[i];
          try {
            var { count: imgCount } = await client.from('images').select('*', { count: 'exact', head: true }).eq('group_id', gid);
            var { count: vidCount } = await client.from('videos').select('*', { count: 'exact', head: true }).eq('group_id', gid);
            var { data: story } = await client.from('stories').select('id').eq('group_id', gid).single();
            var { data: final } = await client.from('final_projects').select('*').eq('group_id', gid).single();
            result.push({
              id: gid, name: names[i],
              imageCount: imgCount||0, videoCount: vidCount||0,
              hasStory: !!(story),
              hasFinal: !!(final && final.video_url),
              published: !!(final && final.publish_status)
            });
          } catch(e) {
            result.push({ id: gid, name: names[i], imageCount:0, videoCount:0, hasStory:false, hasFinal:false, published:false });
          }
        }
        return result;
      }

      // 本地模式
      var allData = lsGet('csu-ai-works-data') || {};
      for (var j = 0; j < gids.length; j++) {
        var gid2 = gids[j], d = allData[gid2] || {};
        var ic = 0, vc = 0;
        if (d.visualCreation) { for (var vi=0; vi<d.visualCreation.length; vi++) { if (d.visualCreation[vi].imageData) ic++; } }
        if (d.dynamicGeneration) { for (var vj=0; vj<d.dynamicGeneration.length; vj++) { if (d.dynamicGeneration[vj].videoData) vc++; } }
        result.push({ id: gid2, name: names[j], imageCount:ic, videoCount:vc,
          hasStory:!!(d.creativeOrigin&&(d.creativeOrigin.initialIdea||d.creativeOrigin.storySummary)),
          hasFinal:!!(d.finalWork&&d.finalWork.videoData),
          published: lsGet('csu-publish-'+gid2)||false });
      }
      return result;
    },

    /** 发布/取消发布 */
    setPublishStatus: async function(gid, status) {
      init();
      if (mode === 'cloud' && client) {
        await client.from('final_projects').update({ publish_status: status }).eq('group_id', gid);
        return { ok: true };
      }
      lsSet('csu-publish-'+gid, status);
      return { ok: true };
    }
  };


  // ================================================================
  //  文件存储模块 Storage
  // ================================================================
  var Storage = {

    /**
     * 上传图片到云端 → 返回公开URL
     * 本地模式返回base64 data URL
     */
    uploadImage: async function(gid, file) {
      init();

      if (mode === 'cloud' && client) {
        var filePath = gid + '/images/' + Date.now() + '_' + file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        var { data, error } = await client.storage.from('images').upload(filePath, file, {
          cacheControl: '3600',
          upsert: false
        });
        if (error) {
          console.error('❌ [DB] 图片上传失败:', error.message);
          // 降级：返回base64
          return await Storage._uploadImageLocal(file);
        }
        var { data: urlData } = client.storage.from('images').getPublicUrl(filePath);
        return { ok: true, url: urlData.publicUrl, isBase64: false };
      }

      return await Storage._uploadImageLocal(file);
    },

    /** 本地图片上传（base64压缩） */
    _uploadImageLocal: function(file) {
      return new Promise(function(resolve) {
        var reader = new FileReader();
        reader.onload = function(e) {
          var img = new Image();
          img.onload = function() {
            var w = img.width, h = img.height, maxW = 1200;
            if (w > maxW) { h = Math.round(h * (maxW / w)); w = maxW; }
            var c = document.createElement('canvas'); c.width = w; c.height = h;
            c.getContext('2d').drawImage(img, 0, 0, w, h);
            resolve({ ok: true, url: c.toDataURL('image/jpeg', 0.75), isBase64: true });
          };
          img.src = e.target.result;
        };
        reader.readAsDataURL(file);
      });
    },

    /**
     * 上传视频到云端 → 返回公开URL
     * 本地模式返回blob URL
     */
    uploadVideo: async function(gid, file) {
      init();

      if (mode === 'cloud' && client) {
        var filePath = gid + '/videos/' + Date.now() + '_' + file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        var { data, error } = await client.storage.from('videos').upload(filePath, file, {
          cacheControl: '3600',
          upsert: false
        });
        if (error) {
          console.error('❌ [DB] 视频上传失败:', error.message);
          return { ok: true, url: URL.createObjectURL(file), isBlob: true };
        }
        var { data: urlData } = client.storage.from('videos').getPublicUrl(filePath);
        return { ok: true, url: urlData.publicUrl, isBlob: false };
      }

      return { ok: true, url: URL.createObjectURL(file), isBlob: true };
    }
  };


  // ================================================================
  //  初始化Supabase数据表（首次使用）
  // ================================================================
  var Setup = {
    /**
     * 检查数据表是否存在，如不存在则提示
     */
    checkTables: async function() {
      init();
      if (mode !== 'cloud' || !client) {
        return { ready: false, message: '当前为本地模式，无需检查云端数据表' };
      }
      try {
        // 尝试查询groups表
        var { error } = await client.from('groups').select('id', { count: 'exact', head: true });
        if (error) {
          return { ready: false, message: '⚠️ 数据表未创建。请将 supabase-schema.sql 复制到Supabase SQL Editor中执行。错误: ' + error.message };
        }
        return { ready: true, message: '✅ 数据表已就绪' };
      } catch(e) {
        return { ready: false, message: '❌ 无法连接Supabase: ' + e.message };
      }
    },

    /**
     * 初始化四组账号（首次部署时调用）
     */
    seedGroups: async function() {
      init();
      if (mode !== 'cloud' || !client) return { ok: false, message: '仅云端模式可用' };

      var groups = [
        { account: 'xinghuo', group_name: '星火先锋组', password: 'xinghuo2026' },
        { account: 'zhichuang', group_name: '智创先锋组', password: 'zhichuang2026' },
        { account: 'guangying', group_name: '光影先锋组', password: 'guangying2026' },
        { account: 'weilai', group_name: '未来先锋组', password: 'weilai2026' }
      ];

      var results = [];
      for (var i = 0; i < groups.length; i++) {
        var g = groups[i];
        var hashed = await hashPassword(g.password);
        var { error } = await client.from('groups').upsert({
          account: g.account, group_name: g.group_name,
          password_hash: hashed, status: 'active'
        }, { onConflict: 'account' });
        results.push({ account: g.account, ok: !error, error: error ? error.message : null });
      }

      // 创建教师Supabase Auth用户
      try {
        var { error: signUpError } = await client.auth.signUp({
          email: 'teacher@csu-ai.camp',
          password: APP_CONFIG.teacherAccount.password
        });
        // 忽略"用户已存在"的错误
      } catch(e) {}

      return { ok: true, results: results };
    }
  };


  // ==================== 公开API ====================
  return {
    // 属性
    get mode() { init(); return mode; },
    isCloud: function() { init(); return mode === 'cloud'; },
    getClient: function() { init(); return client; },

    // 模块
    auth: Auth,
    data: Data,
    storage: Storage,
    setup: Setup,

    // 初始化（显式调用）
    init: init
  };

})();
