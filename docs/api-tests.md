# Places API checks

These commands assume the app is running with `npm run dev`, and that `.env.local`
contains valid AWS credentials, an S3 bucket, and an `UPLOAD_CODE`.

Set the base URL and upload code in PowerShell:

```powershell
$base = "http://localhost:3000"
$uploadCode = "change-me-shared-passphrase"
```

## List places

```powershell
curl.exe "$base/api/places"
```

## Find nearby places

```powershell
curl.exe "$base/api/places/nearby?lat=12.9716&lng=77.5946&radius=500"
```

## Create a place

The upload policy requires files between 1 MB and `MAX_UPLOAD_MB`.

```powershell
$body = @{
  name = "Test heritage place"
  lat = 12.9716
  lng = 77.5946
  accuracy_m = 15
  consent = $true
} | ConvertTo-Json
$body | Set-Content .\create-place.json

curl.exe "$base/api/places" `
  -X POST `
  -H "x-upload-code: $uploadCode" `
  -H "content-type: application/json" `
  --data-binary "@create-place.json" `
  -o create-response.json

$created = Get-Content .\create-response.json | ConvertFrom-Json

$created.id
$created.upload.url
$created.upload.fields
```

## Upload a PLY file

The browser sends the returned fields before the file. PowerShell's
`Invoke-WebRequest` does not reproduce that multipart ordering reliably, so use
this small Python helper for the S3 POST:

```powershell
@'
import sys
import requests

upload_url = sys.argv[1]
file_path = sys.argv[2]
fields = {}
for item in sys.argv[3:]:
    key, value = item.split("=", 1)
    fields[key] = value
with open(file_path, "rb") as file:
    response = requests.post(
        upload_url,
        data=fields,
        files={"file": ("scan.ply", file, "application/octet-stream")},
    )
response.raise_for_status()
'@ | Set-Content "$env:TEMP\upload-sog.py"

# Install requests once if needed: py -m pip install requests
$fieldArgs = @()
$created.upload.fields.psobject.Properties | ForEach-Object {
  $fieldArgs += "$($_.Name)=$($_.Value)"
}
py "$env:TEMP\upload-sog.py" $created.upload.url "C:\path\to\scan.ply" $fieldArgs
```

## Complete the upload

```powershell
curl.exe "$base/api/places/$($created.id)/complete" `
  -X POST `
  -H "x-upload-code: $uploadCode"
```

## Read a place

```powershell
curl.exe "$base/api/places/$($created.id)"
```

## Verify the duplicate guard

Run the create command again with the same coordinates:

```powershell
curl.exe "$base/api/places" `
  -X POST `
  -H "x-upload-code: $uploadCode" `
  -H "content-type: application/json" `
  --data-binary "@create-place.json"
```

It must return HTTP `409` and an `existing` object containing the first place's
`id`, `name`, and `status`.
