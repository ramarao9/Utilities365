import { retrieveEntitites, retrieveAttributes, retrieveEntity } from '../helpers/webAPIClientHelper'

import { metadataCache } from '@/store/metadataCache'
import {
  AttributeMetadata,
  DateTimeMetadata,
  EntityMetadata,
  LookupMetadata,
  PicklistMetadata
} from '../interfaces/EntityMetadata'

//Retrieves only the Basic Metadata details on the Entity
export const getEntityMetadataBasic = async (entityName: string) => {
  const entities: EntityMetadata[] = await getEntities()

  const entityMetadata = entities.filter(filterEntityByName, entityName.toLowerCase().trim())
  return entityMetadata[0]
}

export const getEntities = async () => {
  let entities = getEntitiesFromStore()

  if (entities == null || entities.length === 0) {
    const filter = '(IsValidForAdvancedFind eq true or ObjectTypeCode lt 10000) and PrimaryIdAttribute ne null'
    const entityProperties = getEntityProperties()
    const retrieveEntitiesResponse = await retrieveEntitites(entityProperties, filter)

    entities = retrieveEntitiesResponse.value

    if (entities != null) {
      updateEntitiesInStore(entities)
    }
  }
  return entities
}

//Returns the complete information including the Attributes, Relationships etc.
export const getEntity = async (entityName: string) => {
  let entitiesAttributeMetadata = getEntitiesAttributeCollectionFromStore(entityName)

  let entityMetadata: EntityMetadata =
    entitiesAttributeMetadata != null
      ? entitiesAttributeMetadata.find(
          (x: EntityMetadata) =>
            x.LogicalName === entityName || x.EntitySetName === entityName || x.LogicalCollectionName === entityName
        )
      : null

  if (entityMetadata == null || entityMetadata.Attributes == null || entityMetadata.Attributes.length === 0) {
    entityMetadata = await getEntityMetadataBasic(entityName)

    const retrieveAttributesResponse = await retrieveAttributes(
      `LogicalName='${entityMetadata.LogicalName}'`,
      undefined,
      ['DisplayName', 'AttributeType', 'LogicalName', 'IsValidForCreate', 'IsValidForUpdate'],
      undefined,
      undefined
    )

    const attributes = retrieveAttributesResponse.value as AttributeMetadata[]

    const retrievePicklistResponse = await retrieveAttributes(
      `LogicalName='${entityMetadata.LogicalName}'`,
      'Microsoft.Dynamics.CRM.PicklistAttributeMetadata',
      ['LogicalName', 'IsValidForCreate', 'IsValidForUpdate'],
      undefined,
      [{ property: 'OptionSet' }]
    )

    const entityPicklistAttributes = retrievePicklistResponse.value as PicklistMetadata[]

    const retrieveDatetimeResponse = await retrieveAttributes(
      `LogicalName='${entityMetadata.LogicalName}'`,
      'Microsoft.Dynamics.CRM.DateTimeAttributeMetadata',
      ['LogicalName', 'IsValidForCreate', 'IsValidForUpdate', 'DateTimeBehavior'],
      undefined,
      undefined
    )

    const entityDatetimeAttributes = retrieveDatetimeResponse.value as DateTimeMetadata[]

    const retrieveLookupResponse = await retrieveAttributes(
      `LogicalName='${entityMetadata.LogicalName}'`,
      'Microsoft.Dynamics.CRM.LookupAttributeMetadata',
      ['LogicalName', 'IsValidForCreate', 'IsValidForUpdate', 'Targets'],
      undefined,
      undefined
    )

    const entityLookupAttributes = retrieveLookupResponse.value as LookupMetadata[]

    if (entityMetadata != null) {
      entityMetadata.Attributes = attributes
      entityMetadata.PicklistAttributes = entityPicklistAttributes
      entityMetadata.DateTimeAttributes = entityDatetimeAttributes
      entityMetadata.LookupAttributes = entityLookupAttributes

      const relationships = await getRelationships(entityMetadata.LogicalName)
      entityMetadata.ManyToOneRelationships = relationships.ManyToOneRelationships
    }

    if (entitiesAttributeMetadata == null) {
      entitiesAttributeMetadata = []
    }

    entitiesAttributeMetadata.push(entityMetadata)
    updateEntitiesAttributesInStore(entitiesAttributeMetadata)
  }

  return entityMetadata
}

export const getRelationships = async (entityName: string) => {
  const entityRelationships = await retrieveEntity(
    `LogicalName='${entityName}'`,
    ['LogicalName'],
    [{ property: 'ManyToOneRelationships' }]
  )

  return entityRelationships
}

function filterEntityByName(this: any, entityMetadata: EntityMetadata, i: number, entities: EntityMetadata[]) {
  const entityToFilterBy = <string>(<any>this)
  return (
    entityMetadata.LogicalName.toLowerCase() === entityToFilterBy ||
    entityMetadata.EntitySetName.toLowerCase() === entityToFilterBy ||
    (entityMetadata.LogicalCollectionName && entityMetadata.LogicalCollectionName.toLowerCase() === entityToFilterBy) ||
    (entityMetadata.DisplayName.UserLocalizedLabel != null &&
      entityMetadata.DisplayName.UserLocalizedLabel.Label != null &&
      entityMetadata.DisplayName.UserLocalizedLabel.Label.toLowerCase() === entityToFilterBy)
  )
}

function getEntitiesFromStore() {
  return metadataCache.get().entities
}

function getEntitiesAttributeCollectionFromStore(_entityName: string) {
  return metadataCache.get().entitiesAttributeCollection
}

function updateEntitiesInStore(entities: any) {
  metadataCache.set({ entities })
}

function updateEntitiesAttributesInStore(entitiesAttributeCollection: any) {
  metadataCache.set({ entitiesAttributeCollection })
}

function getEntityProperties() {
  const entityProperties = [
    'DisplayName',
    'LogicalName',
    'DisplayCollectionName',
    'LogicalCollectionName',
    'EntitySetName',
    'ObjectTypeCode',
    'PrimaryNameAttribute',
    'SchemaName',
    'PrimaryIdAttribute',
    'IsCustomizable',
    'OwnershipType',
    'ExternalName'
  ]

  return entityProperties
}
