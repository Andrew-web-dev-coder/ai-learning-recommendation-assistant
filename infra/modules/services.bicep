param prefix string
param location string
param registryName string
param vaultName string
param appSubnetId string
param vaultOperatorIpRules array
param githubRepository string

var vaultSecretsUser = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '4633458b-17de-408a-b874-0445c86b69e6')
var acrPull = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '7f951dda-4ed3-4680-a7ca-43fe172d538d')
var acrPush = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', '8311e382-0749-4cb8-b61a-304f252e45ec')
var reader = subscriptionResourceId('Microsoft.Authorization/roleDefinitions', 'acdd72a7-3385-48ef-bd42-f606fba81ae7')

resource runtime 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${prefix}-runtime'
  location: location
}

resource release 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: '${prefix}-release'
  location: location
}

resource federation 'Microsoft.ManagedIdentity/userAssignedIdentities/federatedIdentityCredentials@2023-01-31' = {
  parent: release
  name: 'github-production'
  properties: {
    audiences: ['api://AzureADTokenExchange']
    issuer: 'https://token.actions.githubusercontent.com'
    subject: 'repo:${githubRepository}:environment:production'
  }
}

resource registry 'Microsoft.ContainerRegistry/registries@2023-07-01' = {
  name: registryName
  location: location
  sku: { name: 'Basic' }
  properties: {
    adminUserEnabled: false
    // ACR Basic uses a public service endpoint. Images require authenticated pull.
    publicNetworkAccess: 'Enabled'
  }
}

resource vault 'Microsoft.KeyVault/vaults@2023-07-01' = {
  name: vaultName
  location: location
  properties: {
    tenantId: tenant().tenantId
    sku: { family: 'A', name: 'standard' }
    enableRbacAuthorization: true
    enableSoftDelete: true
    enablePurgeProtection: true
    softDeleteRetentionInDays: 90
    publicNetworkAccess: 'Enabled'
    networkAcls: {
      bypass: 'None'
      defaultAction: 'Deny'
      virtualNetworkRules: [{ id: appSubnetId }]
      ipRules: [for cidr in vaultOperatorIpRules: { value: cidr }]
    }
  }
}

resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${prefix}-logs'
  location: location
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
    workspaceCapping: { dailyQuotaGb: json('0.1') }
    features: { disableLocalAuth: true }
  }
}

resource runtimeSecretRead 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(vault.id, runtime.id, vaultSecretsUser)
  scope: vault
  properties: {
    principalId: runtime.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: vaultSecretsUser
  }
}

resource runtimeImagePull 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(registry.id, runtime.id, acrPull)
  scope: registry
  properties: {
    principalId: runtime.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: acrPull
  }
}

resource releaseImagePush 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(registry.id, release.id, acrPush)
  scope: registry
  properties: {
    principalId: release.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: acrPush
  }
}

resource releaseRegistryRead 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(registry.id, release.id, reader)
  scope: registry
  properties: {
    principalId: release.properties.principalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: reader
  }
}

output registryLoginServer string = registry.properties.loginServer
output vaultUri string = vault.properties.vaultUri
output runtimeIdentityId string = runtime.id
output runtimeClientId string = runtime.properties.clientId
output releasePrincipalId string = release.properties.principalId
output releaseClientId string = release.properties.clientId
output workspaceId string = logs.id
