import { z } from 'zod';
import type { CreativeReportMaterial, CreativeReportRow } from '../wxt/api/types.js';
import {
  readWxtEntityPage, readWxtEntityPlatformCode, wxtEntityPageInput, wxtEntityPageOutputFields,
  wxtEntityPlatformCode, wxtEntityReportRowFields,
} from './wxt-entity-page.js';
import { readWxtEntityId, readWxtReportText, wxtEntityIdSchema } from './wxt-reports.js';

const creativeMaterial = z.strictObject({
  material_id: wxtEntityIdSchema.nullable(), name: z.string().nullable(),
  origin_type: wxtEntityPlatformCode, format: wxtEntityPlatformCode, audit_status: wxtEntityPlatformCode,
});
const creativeMaterials = z.array(creativeMaterial).nullable();
const creativeRow = z.strictObject({
  ...wxtEntityReportRowFields,
  creative_id: wxtEntityIdSchema,
  name: z.string().nullable(),
  creative_type: wxtEntityPlatformCode,
  online_status: wxtEntityPlatformCode,
  audit_status: wxtEntityPlatformCode,
  primary_material_id: wxtEntityIdSchema.nullable(),
  promotion_material: creativeMaterial.nullable(),
  media_materials: creativeMaterials,
  title_materials: z.array(creativeMaterial.extend({ content: z.string().nullable() })).nullable(),
  variant_materials: z.array(creativeMaterials).nullable(),
});

export const wxtCreativePageInput = wxtEntityPageInput('search', '创意');
export const wxtCreativePageOutput = z.strictObject({ ...wxtEntityPageOutputFields, rows: z.array(creativeRow) });

function materialFields(source: CreativeReportMaterial) {
  return {
    material_id: readWxtEntityId(source.id), name: readWxtReportText(source.name),
    origin_type: readWxtEntityPlatformCode(source.originType), format: readWxtEntityPlatformCode(source.format),
    audit_status: readWxtEntityPlatformCode(source.auditStatus),
  };
}

const hasMaterialFields = (material: ReturnType<typeof materialFields>) => Object.values(material).some(value => value !== null);

function readCreativeMaterial(source: CreativeReportMaterial | null) {
  if (!source) return null;
  const material = materialFields(source);
  return hasMaterialFields(material) ? material : null;
}

function readCreativeMaterials(source: CreativeReportMaterial[] | null) {
  return source?.flatMap(item => {
    const material = readCreativeMaterial(item);
    return material === null ? [] : [material];
  }) ?? null;
}

export async function wxtCreativePageTool(args: z.infer<typeof wxtCreativePageInput>) {
  const { result } = await readWxtEntityPage(args, 'creativePage', 'search', (raw: CreativeReportRow) => {
    const creativeId = readWxtEntityId(raw.creativeId);
    if (!creativeId) return null;
    return {
      creative_id: creativeId,
      name: readWxtReportText(raw.name), creative_type: readWxtEntityPlatformCode(raw.creativeType),
      online_status: readWxtEntityPlatformCode(raw.onlineStatus), audit_status: readWxtEntityPlatformCode(raw.auditStatus),
      primary_material_id: readWxtEntityId(raw.primaryMaterialId),
      promotion_material: readCreativeMaterial(raw.promotionMaterial),
      media_materials: readCreativeMaterials(raw.mediaMaterials),
      title_materials: raw.titleMaterials?.map(item => ({ ...materialFields(item), content: readWxtReportText(item.content) }))
        .filter(hasMaterialFields) ?? null,
      variant_materials: raw.variantMaterials?.map(readCreativeMaterials) ?? null,
    };
  });
  return result;
}
