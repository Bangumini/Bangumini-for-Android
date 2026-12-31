$ErrorActionPreference = "Stop"
$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$androidJar = "$env:ANDROID_HOME\platforms\android-36\android.jar"
if (-not (Test-Path $androidJar)) {
  throw "Android SDK android.jar not found at $androidJar"
}
$classesDir = Join-Path $scriptDir "build\classes"
$libsDir = Join-Path $scriptDir "libs"
New-Item -ItemType Directory -Force -Path $classesDir, $libsDir | Out-Null
javac --release 11 -classpath $androidJar -d $classesDir (Join-Path $scriptDir "src\com\bangumini\nsh\BanguminiAndroidBridge.java")
jar cf (Join-Path $libsDir "bangumini-android-bridge.jar") -C $classesDir .
Remove-Item -Recurse -Force (Join-Path $scriptDir "build")
Write-Host "Built $(Join-Path $libsDir 'bangumini-android-bridge.jar')"
