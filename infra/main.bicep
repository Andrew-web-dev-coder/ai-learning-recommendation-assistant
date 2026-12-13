targetScope = 'resourceGroup'

@allowed(['swedencentral', 'northeurope'])
param location string = 'swedencentral'
param prefix string
param appName string
param postgresName string
param registryName string
param vaultName string
param githubRepository string
param postgresAdministrator string
@secure()
@minLength(12)
param postgresAdministratorPassword string
param vaultOperatorIpRules array = []
param operatorCidrs array = []
param dbName string = 'assessment'
param dbUser string = 'assessment_runtime'
param oidcIssuer string = ''
param oidcClientId string = ''
@description('Leave empty during foundation bootstrap. Supply the immutable assessment image digest to create or update the Web App.')
param imageDigest string = ''
@description('Only enable after confirmation of restricted rollout checks and owner authorization.')
param allowPublicApp bool = false

module network 'modules/network.bicep' = {
  name: 'assessment-network'
  params: {
    name: '${prefix}-vnet'
    location: location
    postgresName: postgresName
  }
}

module services 'modules/services.bicep' = {
  name: 'assessment-services'
  params: {
    prefix: prefix
    location: location
    registryName: registryName
    vaultName: vaultName
    appSubnetId: network.outputs.appSubnetId
    vaultOperatorIpRules: vaultOperatorIpRules
    githubRepository: githubRepository
  }
}

module postgres 'modules/postgres.bicep' = {
  name: 'assessment-postgres'
  params: {
    name: postgresName
    location: location
    administratorLogin: postgresAdministrator
    administratorPassword: postgresAdministratorPassword
    subnetId: network.outputs.dbSubnetId
    privateDnsId: network.outputs.privateDnsId
  }
}

module web 'modules/web.bicep' = if (!empty(imageDigest)) {
  name: 'assessment-web'
  params: {
    name: appName
    location: location
    appSubnetId: network.outputs.appSubnetId
    registryLoginServer: services.outputs.registryLoginServer
    workspaceId: services.outputs.workspaceId
    vaultUri: services.outputs.vaultUri
    runtimeIdentityId: services.outputs.runtimeIdentityId
    runtimeClientId: services.outputs.runtimeClientId
    releasePrincipalId: services.outputs.releasePrincipalId
    imageDigest: imageDigest
    dbHost: postgres.outputs.host
    dbName: dbName
    dbUser: dbUser
    oidcIssuer: oidcIssuer
    oidcClientId: oidcClientId
    operatorCidrs: operatorCidrs
    allowPublicApp: allowPublicApp
  }
}

output releaseClientId string = services.outputs.releaseClientId
output registryLoginServer string = services.outputs.registryLoginServer
output webHostname string = !empty(imageDigest) ? web!.outputs.hostname : ''
