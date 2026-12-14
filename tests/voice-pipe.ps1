# No recording device, sound output, or disk audio. Run the shipped recognition loop.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
. (Join-Path $PSScriptRoot '../host/recognize.ps1')
$engine = [System.Speech.Recognition.SpeechRecognitionEngine]::new()
$culture = $engine.RecognizerInfo.Culture
$phrase = if ($culture.Name -eq 'zh-TW') { -join [char[]](0x6e2c,0x8a66,0x8a9e,0x97f3) } else { 'local test' }
$synth = [System.Speech.Synthesis.SpeechSynthesizer]::new()
$wave = [System.IO.MemoryStream]::new()
try {
    $synth.SetOutputToWaveStream($wave)
    $voice = $synth.GetInstalledVoices($culture) | Where-Object {$_.Enabled} | Select-Object -First 1
    if (!$voice) { throw 'No voice for recognizer language' }
    $synth.SelectVoice($voice.VoiceInfo.Name)
    $synth.Speak($phrase)
    $synth.SetOutputToNull()
    $wave.Position = 0
    $engine.SetInputToWaveStream($wave)
    $builder = [System.Speech.Recognition.GrammarBuilder]::new()
    $builder.Culture = $engine.RecognizerInfo.Culture
    $builder.Append($phrase)
    $engine.LoadGrammar([System.Speech.Recognition.Grammar]::new($builder))
    $text = Invoke-CompanionRecognition $engine
    [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
    [Console]::Out.Write((@{ok=$true;text=$text;matched=($text -eq $phrase);culture=$culture.Name} | ConvertTo-Json -Compress))
} finally { $engine.Dispose(); $synth.Dispose(); $wave.Dispose() }
