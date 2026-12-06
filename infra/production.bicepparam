using './main.bicep'

// Copy this reference file outside Git and supply approved names and operator inputs.
param location = 'swedencentral'
param prefix = 'and13-assessment'
param appName = 'and13-assessment-web-example'
param postgresName = 'and13-assessment-pg-example'
param registryName = 'and13assessmentexample'
param vaultName = 'and13-assessment-example'
param githubRepository = 'Andrew-web-dev-coder/ai-learning-recommendation-assistant'
param postgresAdministrator = 'assessment_owner'
param postgresAdministratorPassword = readEnvironmentVariable('AND13_POSTGRES_ADMIN_PASSWORD')
param imageDigest = ''
param allowPublicApp = false
