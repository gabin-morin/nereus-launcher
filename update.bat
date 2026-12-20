@echo off
setlocal
cd /d "%~dp0"

echo ========================================
echo       NEREUS - GITHUB RELEASE
echo ========================================

set "OWNER=gabin-morin"
set "REPO=nereus-launcher"

:: Version depuis package.json
for /f "delims=" %%V in ('powershell -NoProfile -Command "(Get-Content package.json -Raw | ConvertFrom-Json).version"') do set "VERSION=%%V"

if not defined VERSION (
    echo [ERREUR] Version introuvable
    pause
    exit /b 1
)

echo Version detectee : %VERSION%
echo.

powershell -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $token=$env:GH_TOKEN; if (!$token) { throw 'GH_TOKEN manquant' }; $headers=@{Authorization=('Bearer '+$token);Accept='application/vnd.github+json';'X-GitHub-Api-Version'='2022-11-28'}; $owner='%OWNER%'; $repo='%REPO%'; $v='%VERSION%'; $tag='v'+$v; $api='https://api.github.com/repos/'+$owner+'/'+$repo; $sourceExe='release/Nereus Launcher Setup '+$v+'.exe'; $sourceMap=$sourceExe+'.blockmap'; $targetExe='Nereus-Launcher-Setup-'+$v+'.exe'; $targetMap=$targetExe+'.blockmap'; $files=@(@{Source='release/latest.yml';Target='latest.yml'},@{Source=$sourceExe;Target=$targetExe},@{Source=$sourceMap;Target=$targetMap}); foreach ($f in $files) { if (!(Test-Path -LiteralPath $f.Source -PathType Leaf)) { throw ('Fichier manquant : '+$f.Source) } }; $yamlPath=(Resolve-Path 'release/latest.yml').Path; $yaml=Get-Content -LiteralPath $yamlPath -Raw; $yaml=$yaml.Replace(('Nereus Launcher Setup '+$v+'.exe'),$targetExe); [IO.File]::WriteAllText($yamlPath,$yaml,[Text.UTF8Encoding]::new($false)); try { $release=Invoke-RestMethod -Uri ($api+'/releases/tags/'+$tag) -Headers $headers; Write-Host ('Release existante : '+$tag) } catch { if ($_.Exception.Response.StatusCode.value__ -ne 404) { throw }; Write-Host ('Creation de '+$tag); $body=@{tag_name=$tag;name=$tag;generate_release_notes=$true;draft=$false;prerelease=$false}|ConvertTo-Json; $release=Invoke-RestMethod -Method Post -Uri ($api+'/releases') -Headers $headers -ContentType 'application/json' -Body $body }; $uploadUrl=$release.upload_url.Split('{')[0]; foreach ($f in $files) { $old=$release.assets | Where-Object { $_.name -eq $f.Target -or $_.name -eq $f.Source.Split('/')[-1] -or $_.name -eq $f.Target.Replace('-','.') }; foreach ($asset in $old) { Invoke-RestMethod -Method Delete -Uri $asset.url -Headers $headers | Out-Null; Write-Host ('Ancien asset supprime : '+$asset.name) }; $url=$uploadUrl+'?name='+[uri]::EscapeDataString($f.Target); Invoke-RestMethod -Method Post -Uri $url -Headers $headers -ContentType 'application/octet-stream' -InFile (Resolve-Path -LiteralPath $f.Source).Path | Out-Null; Write-Host ('UPLOAD OK : '+$f.Target) -ForegroundColor Green }; Write-Host 'RELEASE PUBLIEE AVEC SUCCES !' -ForegroundColor Green"

if errorlevel 1 (
    echo.
    echo [ERREUR] Publication echouee.
    pause
    exit /b 1
)

echo.
echo PUBLICATION TERMINEE !
pause