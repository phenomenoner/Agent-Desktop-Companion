# The parent closes the input pipe on release. No audio goes through the pipe.
function Invoke-CompanionRecognition($Engine) {
    $eventId = 'VoiceRecognition_' + [Guid]::NewGuid().ToString('N')
    $signal = [Console]::OpenStandardInput()
    $release = $signal.ReadAsync((New-Object byte[] 1),0,1)
    Register-ObjectEvent -InputObject $Engine -EventName RecognizeCompleted -SourceIdentifier $eventId | Out-Null
    try {
        if ($release.IsCompleted) { return '' }
        $Engine.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Single)
        [Console]::Out.WriteLine('ready')
        [Console]::Out.Flush()
        $clock = [Diagnostics.Stopwatch]::StartNew()
        do {
            $completed = Get-Event -SourceIdentifier $eventId -ErrorAction SilentlyContinue | Select-Object -First 1
            if ($completed) { break }
            if ($release.IsCompleted -or $clock.ElapsedMilliseconds -ge 10000) {
                $Engine.RecognizeAsyncStop()
                $completed = Wait-Event -SourceIdentifier $eventId -Timeout 2
                break
            }
            Start-Sleep -Milliseconds 25
        } while ($true)
        if (!$completed -or $completed.SourceEventArgs.Error) { throw 'Recognition failed' }
        if ($null -ne $completed.SourceEventArgs.Result) { return $completed.SourceEventArgs.Result.Text }
        return ''
    } finally {
        Unregister-Event -SourceIdentifier $eventId -ErrorAction SilentlyContinue
        Remove-Event -SourceIdentifier $eventId -ErrorAction SilentlyContinue
        $signal.Dispose()
    }
}
