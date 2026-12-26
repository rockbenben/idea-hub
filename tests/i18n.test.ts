import { describe, it, expect } from 'vitest';
import { MESSAGES } from '../web/src/i18n';

describe('i18n dictionaries', () => {
  it('zh and en have identical key sets', () => {
    const zh = Object.keys(MESSAGES.zh).sort();
    const en = Object.keys(MESSAGES.en).sort();
    expect(en).toEqual(zh);
  });

  it('includes footer links and sponsorship guidance in both languages', () => {
    for (const lang of ['zh', 'en'] as const) {
      expect(MESSAGES[lang]['sponsor.benefits_title']).toContain('100');
      for (const key of ['footer.plan', 'footer.wechat', 'nav.sponsor', 'sponsor.title', 'sponsor.intro', 'sponsor.memo', 'sponsor.verify']) {
        expect(MESSAGES[lang][key]).toBeTruthy();
      }
    }
  });

  it('covers all 7 categories and the 5-status machine', () => {
    for (const k of ['web', 'extension', 'desktop', 'mobile', 'script_cli', 'game', 'other']) {
      expect(MESSAGES.zh[`cat.${k}`]).toBeTruthy();
      expect(MESSAGES.en[`cat.${k}`]).toBeTruthy();
    }
    for (const s of ['pending', 'queued', 'in_progress', 'delivered', 'rejected']) {
      expect(MESSAGES.zh[`status.${s}`]).toBeTruthy();
      expect(MESSAGES.en[`status.${s}`]).toBeTruthy();
    }
  });

  it('has no leftover keys from the pre-Task-24 status machine', () => {
    for (const k of ['status.approved', 'status.scheduled', 'status.completed', 'stats.completed', 'meta.completed']) {
      expect(MESSAGES.zh[k]).toBeUndefined();
      expect(MESSAGES.en[k]).toBeUndefined();
    }
  });

  it('has the reject_reason and sponsor detail keys', () => {
    expect(MESSAGES.zh['detail.reject_reason']).toBe('拒绝原因');
    expect(MESSAGES.en['detail.reject_reason']).toBe('Rejected because');
    expect(MESSAGES.zh['detail.sponsor']).toBeTruthy();
    expect(MESSAGES.en['detail.sponsor']).toBeTruthy();
  });

  it('renamed 批注 back to 评论', () => {
    expect(MESSAGES.zh['idea.comments']).toBe('评论');
    expect(MESSAGES.zh['comment.post']).toBe('发表评论');
  });
});
