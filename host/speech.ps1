param([ValidateSet('availability', 'speak', 'listen')][string]$Mode)
$ErrorActionPreference = 'Stop'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
try {
    if ($Mode -eq 'listen') { . (Join-Path $PSScriptRoot 'recognize.ps1') }
    else { $request = [Console]::In.ReadToEnd() | ConvertFrom-Json }
    Add-Type -AssemblyName System.Speech
    switch ($Mode) {
        'availability' {
            $canSpeak = $false
            $canListen = $false
            try {
                $synth = [System.Speech.Synthesis.SpeechSynthesizer]::new()
                try { $canSpeak = @($synth.GetInstalledVoices() | Where-Object { $_.Enabled }).Count -gt 0 }
                finally { $synth.Dispose() }
            } catch { }
            try { $canListen = @([System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()).Count -gt 0 } catch { }
            $result = @{ ok = $true; speak = $canSpeak; listen = $canListen }
        }
        'speak' {
            if ($request.text -isnot [string] -or [string]::IsNullOrWhiteSpace($request.text) -or $request.text.Length -gt 4000) { throw 'Invalid input' }
            $synth = [System.Speech.Synthesis.SpeechSynthesizer]::new()
            try { $synth.SetOutputToDefaultAudioDevice(); $synth.Speak($request.text) }
            finally { $synth.Dispose() }
            $result = @{ ok = $true }
        }
        'listen' {
            $engine = [System.Speech.Recognition.SpeechRecognitionEngine]::new()
            try {
                $engine.InitialSilenceTimeout = [TimeSpan]::FromSeconds(10)
                $engine.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(1200)
                $engine.EndSilenceTimeoutAmbiguous = [TimeSpan]::FromMilliseconds(1500)
                $engine.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
                $engine.SetInputToDefaultAudioDevice()
                $transcript = Invoke-CompanionRecognition $engine
                $result = @{ ok = $true; text = $transcript }
            } finally { $engine.Dispose() }
        }
    }
    [Console]::Out.Write(($result | ConvertTo-Json -Compress))
} catch { exit 1 }
