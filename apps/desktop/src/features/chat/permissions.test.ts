import { describe, expect, it } from 'vitest';

import { can, CONVERSATION_PERMISSIONS, isManager, roleLabel } from './permissions';

describe('permissions：会话内权限矩阵（与后端 core/authz.py 对齐）', () => {
  it('群主拥有全部动作', () => {
    for (const action of CONVERSATION_PERMISSIONS.owner) {
      expect(can('owner', action)).toBe(true);
    }
    expect(can('owner', 'member.role_change')).toBe(true);
  });

  it('管理员可以邀请/移除/改群资料，但不能改角色', () => {
    expect(can('admin', 'conversation.member_add')).toBe(true);
    expect(can('admin', 'conversation.member_remove')).toBe(true);
    expect(can('admin', 'conversation.update')).toBe(true);
    expect(can('admin', 'member.role_change')).toBe(false);
  });

  it('普通成员不能管理他人，但可以发消息/撤回/置顶', () => {
    expect(can('member', 'message.send')).toBe(true);
    expect(can('member', 'member.pin')).toBe(true);
    expect(can('member', 'conversation.member_add')).toBe(false);
    expect(can('member', 'conversation.member_remove')).toBe(false);
    expect(can('member', 'conversation.update')).toBe(false);
    expect(can('member', 'member.role_change')).toBe(false);
  });

  it('Bot 只能读与发', () => {
    expect(can('bot', 'message.send')).toBe(true);
    expect(can('bot', 'conversation.read')).toBe(true);
    expect(can('bot', 'message.recall')).toBe(false);
    expect(can('bot', 'conversation.member_add')).toBe(false);
  });

  it('未知角色默认拒绝（fail-closed）', () => {
    expect(can(undefined, 'message.send')).toBe(false);
    expect(can(null, 'conversation.read')).toBe(false);
    expect(can('stranger', 'message.send')).toBe(false);
  });

  it('isManager 只认群主与管理员', () => {
    expect(isManager('owner')).toBe(true);
    expect(isManager('admin')).toBe(true);
    expect(isManager('member')).toBe(false);
    expect(isManager(undefined)).toBe(false);
  });

  it('角色中文标签', () => {
    expect(roleLabel('owner')).toBe('群主');
    expect(roleLabel('admin')).toBe('管理员');
    expect(roleLabel('member')).toBe('成员');
    expect(roleLabel('bot')).toBe('Bot');
    expect(roleLabel('unknown')).toBe('unknown');
  });
});
