param(
    [Parameter(Mandatory = $true)]
    [string]$BotToken,

    [Parameter(Mandatory = $true)]
    [string]$WebhookUrl,

    [Parameter(Mandatory = $true)]
    [string]$SecretToken
)

$uri = "https://api.telegram.org/bot$BotToken/setWebhook"
$body = @{
    url          = $WebhookUrl
    secret_token = $SecretToken
} | ConvertTo-Json

$response = Invoke-RestMethod -Uri $uri -Method Post -ContentType "application/json" -Body $body
$response | ConvertTo-Json -Depth 5
