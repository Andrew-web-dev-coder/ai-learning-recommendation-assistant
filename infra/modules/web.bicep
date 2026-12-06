param name string
param location string
param appSubnetId string
param registryLoginServer string
param imageDigest string
param runtimeIdentityId string
param runtimeClientId string
param releasePrincipalId string
param workspaceId string
param vaultUri string
param oidcIssuer string
param oidcClientId string
param dbHost string
param dbName string
param dbUser string
param operatorCidrs array
param allowPublicApp bool

resource plan 'Microsoft.Web/serverfarms@2024-04-01' = {
  name: '${name}-plan'
  location: location
  kind: 'linux'
  sku: { name: 'B1', tier: 'Basic', capacity: 1 }
  properties: { reserved: true }
}

resource app 'Microsoft.Web/sites@2024-04-01' = {
  name: name
  location: location
  kind: 'app,linux,container'
  identity: {
    type: 'UserAssigned'
    userAssignedIdentities: {
      '${runtimeIdentityId}': {}
    }
  }
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    publicNetworkAccess: 'Enabled'
    virtualNetworkSubnetId: appSubnetId
    keyVaultReferenceIdentity: runtimeIdentityId
    siteConfig: {
      linuxFxVersion: 'DOCKER|${registryLoginServer}/assessment@${imageDigest}'
      acrUseManagedIdentityCreds: true
      acrUserManagedIdentityID: runtimeClientId
      alwaysOn: true
      ftpsState: 'Disabled'
      httpLoggingEnabled: false
      detailedErrorLoggingEnabled: false
      requestTracingEnabled: false
      minTlsVersion: '1.2'
      scmMinTlsVersion: '1.2'
      vnetRouteAllEnabled: true
      healthCheckPath: '/api/health'
      ipSecurityRestrictionsDefaultAction: allowPublicApp ? 'Allow' : 'Deny'
      ipSecurityRestrictions: [for (cidr, index) in operatorCidrs: {
        name: 'operator-${index}'
        ipAddress: cidr
        priority: 100 + index
        action: 'Allow'
      }]
      scmIpSecurityRestrictionsUseMain: false
      scmIpSecurityRestrictionsDefaultAction: 'Deny'
    }
  }
}

resource settings 'Microsoft.Web/sites/config@2024-04-01' = {
  parent: app
  name: 'appsettings'
  properties: {
    NODE_ENV: 'production'
    PORT: '8080'
    WEBSITES_PORT: '8080'
    APP_SERVICE_INGRESS: '1'
    APP_ORIGIN: 'https://${app.properties.defaultHostName}'
    OIDC_ISSUER: oidcIssuer
    OIDC_CLIENT_ID: oidcClientId
    OIDC_CLIENT_SECRET: '@Microsoft.KeyVault(SecretUri=${vaultUri}secrets/oidc-client-secret)'
    SESSION_SECRET: '@Microsoft.KeyVault(SecretUri=${vaultUri}secrets/session-secret)'
    DB_HOST: dbHost
    DB_PORT: '5432'
    DB_NAME: dbName
    DB_USER: dbUser
    DB_PASSWORD: '@Microsoft.KeyVault(SecretUri=${vaultUri}secrets/db-password)'
    DB_TLS: 'require'
  }
}

resource auth 'Microsoft.Web/sites/config@2024-04-01' = {
  parent: app
  name: 'authsettingsV2'
  properties: {
    platform: { enabled: false }
  }
}

resource scm 'Microsoft.Web/sites/basicPublishingCredentialsPolicies@2024-04-01' = {
  parent: app
  name: 'scm'
  properties: { allow: false }
}

resource ftp 'Microsoft.Web/sites/basicPublishingCredentialsPolicies@2024-04-01' = {
  parent: app
  name: 'ftp'
  properties: { allow: false }
}

resource diagnostics 'Microsoft.Insights/diagnosticSettings@2021-05-01-preview' = {
  name: 'assessment-console'
  scope: app
  properties: {
    workspaceId: workspaceId
    logAnalyticsDestinationType: 'Dedicated'
    logs: [
      { category: 'AppServiceConsoleLogs', enabled: true }
    ]
  }
}

resource imageReleaseRole 'Microsoft.Authorization/roleDefinitions@2022-04-01' = {
  name: guid(resourceGroup().id, name, 'and13-image-release')
  properties: {
    roleName: 'AND-13 App Configuration ${uniqueString(resourceGroup().id, name)}'
    description: 'Read and update the App Service web configuration for approved image releases.'
    type: 'CustomRole'
    assignableScopes: [resourceGroup().id]
    permissions: [
      {
        actions: [
          'Microsoft.Web/sites/config/read'
          'Microsoft.Web/sites/config/write'
        ]
      }
    ]
  }
}

resource deployRole 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  name: guid(app.id, releasePrincipalId, imageReleaseRole.id)
  scope: app
  properties: {
    principalId: releasePrincipalId
    principalType: 'ServicePrincipal'
    roleDefinitionId: imageReleaseRole.id
  }
}

output hostname string = app.properties.defaultHostName
