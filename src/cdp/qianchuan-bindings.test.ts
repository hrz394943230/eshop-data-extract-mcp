import { expect, it } from 'vitest';
import { verifyReportBindings } from './qianchuan-material.js';

it.each(['material_type', 'materialType'])('accepts the native translated material label for %s', key => {
  expect(() => verifyReportBindings({}, [[key, '3']], {
    [key]: { Value: '3', ValueStr: '视频' },
  })).not.toThrow();
});

it.each([
  { Value: '4', ValueStr: '视频' },
  { Value: '3', ValueStr: '4' },
  { Value: '3', ValueStr: '4e0' },
  { Value: '3', ValueStr: [] },
  { ValueStr: '视频' },
])('rejects a missing, conflicting or malformed material code: %j', cell => {
  expect(() => verifyReportBindings({}, [['material_type', '3']], { material_type: cell }))
    .toThrow(expect.objectContaining({ code: 'IDENTITY_MISMATCH' }));
});

it('keeps root claims and identifier aliases strict despite material display labels', () => {
  expect(() => verifyReportBindings({ material_type: '4' }, [['material_type', '3']], {
    material_type: { Value: '3', ValueStr: '视频' },
  })).toThrow(expect.objectContaining({ code: 'IDENTITY_MISMATCH' }));
  expect(() => verifyReportBindings({}, [['material_id', '123']], {
    material_id: { Value: '123', ValueStr: '素材名称' },
  })).toThrow(expect.objectContaining({ code: 'IDENTITY_MISMATCH' }));
});
