// Standalone, incremental, owner-operated only. Never called by main.
param productionAppName string
@description('Single trusted public IPv4 address without a mask')
param operatorIPv4 string

resource plan 'Microsoft.Web/serverfarms@2024-04-01' existing = {
  name: '${productionAppName}-plan'
}
resource integration 'Microsoft.Network/virtualNetworks/subnets@2024-05-01' existing = {
  name: 'and13-assessment-neu-vnet/app-integration'
}
resource operator 'Microsoft.Web/sites@2024-04-01' = {
  name: 'and13-db-${uniqueString(resourceGroup().id, productionAppName)}'
  location: 'northeurope'
  kind: 'app,linux'
  properties: {
    serverFarmId: plan.id
    virtualNetworkSubnetId: integration.id
    httpsOnly: true
    publicNetworkAccess: 'Enabled'
    siteConfig: {
      linuxFxVersion: 'NODE|24-lts'
      ftpsState: 'Disabled'
      minTlsVersion: '1.2'
      scmMinTlsVersion: '1.2'
      alwaysOn: true
      ipSecurityRestrictionsDefaultAction: 'Deny'
      scmIpSecurityRestrictionsUseMain: false
      scmIpSecurityRestrictionsDefaultAction: 'Deny'
      scmIpSecurityRestrictions: [
        {
          name: 'operator'
          priority: 100
          action: 'Allow'
          ipAddress: '${operatorIPv4}/32'
        }
      ]
      appSettings: [
        { name: 'SCM_DO_BUILD_DURING_DEPLOYMENT', value: 'false' }
      ]
    }
  }
}
resource scm 'Microsoft.Web/sites/basicPublishingCredentialsPolicies@2024-04-01' = {
  parent: operator
  name: 'scm'
  properties: { allow: false }
}

resource ftp 'Microsoft.Web/sites/basicPublishingCredentialsPolicies@2024-04-01' = {
  parent: operator
  name: 'ftp'
  properties: { allow: false }
}

output operatorName string = operator.name
