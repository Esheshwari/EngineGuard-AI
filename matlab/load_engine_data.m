function engineTable = load_engine_data(filePath)
% LOAD_ENGINE_DATA Load and validate NASA C-MAPSS turbofan sensor datasets.
%
% Syntax:
%   engineTable = load_engine_data('train_FD001.txt')
%
% Description:
%   Parses space-delimited or CSV NASA C-MAPSS files containing 26 columns:
%   unit_number, operational_cycle, op_setting_1..3, and s1..s21.
%   Validates numeric types, removes incomplete rows, deduplicates by
%   (unit_number, operational_cycle), and returns a sorted MATLAB table.

    if nargin < 1 || isempty(filePath)
        error('EngineGuard:MissingInput', 'Provide a path to a NASA C-MAPSS .txt or .csv file.');
    end

    if ~isfile(filePath)
        error('EngineGuard:FileNotFound', 'Dataset file not found: %s', filePath);
    end

    colNames = { ...
        'unit_number', 'operational_cycle', ...
        'op_setting_1', 'op_setting_2', 'op_setting_3', ...
        's1', 's2', 's3', 's4', 's5', 's6', 's7', ...
        's8', 's9', 's10', 's11', 's12', 's13', 's14', ...
        's15', 's16', 's17', 's18', 's19', 's20', 's21' ...
    };

    rawMatrix = readmatrix(filePath);
    if size(rawMatrix, 2) < 26
        error('EngineGuard:InvalidSchema', ...
            'Expected at least 26 numeric columns, found %d.', size(rawMatrix, 2));
    end

    rawMatrix = rawMatrix(:, 1:26);
    validMask = all(isfinite(rawMatrix), 2) & rawMatrix(:, 1) > 0 & rawMatrix(:, 2) > 0;
    cleanMatrix = rawMatrix(validMask, :);

    if isempty(cleanMatrix)
        error('EngineGuard:EmptyData', 'No valid numeric engine cycles found in %s.', filePath);
    end

    engineTable = array2table(cleanMatrix, 'VariableNames', colNames);
    engineTable.unit_number = int32(round(engineTable.unit_number));
    engineTable.operational_cycle = int32(round(engineTable.operational_cycle));

    [~, uniqueIdx] = unique([double(engineTable.unit_number), double(engineTable.operational_cycle)], 'rows', 'stable');
    engineTable = engineTable(uniqueIdx, :);
    engineTable = sortrows(engineTable, {'unit_number', 'operational_cycle'});

    fprintf('[EngineGuard MATLAB] Loaded %d valid cycles across %d engines.\n', ...
        height(engineTable), numel(unique(engineTable.unit_number)));
end
